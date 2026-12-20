import { supabase } from './supabase';
import { collectPages } from './financialMetrics';
import type { MarketplaceOrder, MarketplaceItem } from './marketplaceCsv';

export const channels = { shopee: 'Shopee', tokopedia: 'Tokopedia', tiktokshop: 'TikTok Shop', lazada: 'Lazada', other: 'Lainnya' };
export type Channel = keyof typeof channels;

export const rupiah = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 });

export const unavailableMarketplace = 'Data marketplace belum tersedia. Minta pengelola database memeriksa versi skema Marketplace.';

interface ImportCounts {
  orders_inserted: number;
  items_inserted: number;
  rows_skipped: number;
  orders_updated: number;
  orders_recovered: number;
  orders_unchanged: number;
}

export interface ImportBatch extends Pick<ImportCounts, 'orders_inserted' | 'items_inserted' | 'rows_skipped'> {
  recovery_result: ImportCounts | null;
  id: string;
  channel: Channel;
  file_name: string;
  created_at: string;
  status: 'processing' | 'completed' | 'failed';
  row_count?: number;
  file_size_bytes?: number;
  error_message?: string | null;
}

export interface MarketplaceFilters {
  channel?: Channel;
  from?: string;
  until?: string;
  batchId?: string;
}

export function describeMarketplaceError(error: unknown): string {
  const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : null;
  return ['42P01', '42883', 'PGRST202', 'PGRST205'].includes(String(code))
    ? unavailableMarketplace
    : 'Data marketplace gagal dimuat. Periksa koneksi dan akses admin, lalu coba lagi.';
}

export interface MarketplaceRecord extends Omit<MarketplaceOrder, "items"> {
  id: string;
  batch_id: string;
  channel: Channel;
  marketplace_order_items: MarketplaceItem[];
}

export async function getMarketplaceBatches(signal: AbortSignal) {
  const base = "id,channel,file_name,created_at,status,orders_inserted,items_inserted,rows_skipped,row_count,file_size_bytes,error_message";
  const read = (columns: string) => collectPages((first, last) => supabase.from("marketplace_import_batches")
    .select(columns).order("created_at", { ascending: false }).order("id").range(first, last).abortSignal(signal));
  try { return await read(base + ",recovery_result") as unknown as ImportBatch[]; } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
    if (code !== "42703" && code !== "PGRST204") throw error;
    return (await read(base)).map(batch => ({ ...(batch as unknown as ImportBatch), recovery_result: null }));
  }
}

export async function getMarketplaceOrders({ channel, from, until, batchId }: MarketplaceFilters, signal: AbortSignal) {
  return collectPages((first, last) => {
    let query = supabase.from("marketplace_orders")
      .select("id,batch_id,channel,external_order_id,external_order_status,order_date,payment_method,shipping_courier,order_total,payment_total,return_status,marketplace_import_batches!inner(status),marketplace_order_items(product_name,sku,variation,quantity,returned_quantity,unit_price,line_total)")
      .eq("marketplace_import_batches.status", "completed");
    if (channel) query = query.eq("channel", channel);
    if (batchId) query = query.eq("batch_id", batchId);
    if (from) query = query.gte("order_date", from);
    if (until) query = query.lt("order_date", until);
    return query.order("order_date", { ascending: false }).order("id").range(first, last).abortSignal(signal);
  }) as unknown as Promise<MarketplaceRecord[]>;
}

export async function findExistingOrders(channel: Channel, orders: MarketplaceOrder[]) {
  const ids = new Set<string>();
  let failed = false;
  for (let start = 0; start < orders.length; start += 250) {
    const { data, error } = await supabase.rpc('marketplace_existing_orders', {
      p_channel: channel, p_ids: orders.slice(start, start + 250).map(order => order.external_order_id),
    });
    if (error) throw error;
    for (const order of data as { external_order_id: string; batch_status: string }[]) {
      if (order.batch_status === 'failed') failed = true;
      else ids.add(order.external_order_id);
    }
  }
  return { ids, failed };
}

export function marketplaceRequestId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const id = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  return [id.slice(0, 8), id.slice(8, 12), id.slice(12, 16), id.slice(16, 20), id.slice(20)].join("-");
}

async function hashWithWebCrypto(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function importMarketplaceOrders(
  file: File, channel: Channel, rowCount: number, skipped: number, orders: MarketplaceOrder[],
  requestId: string,
): Promise<ImportCounts> {
  const fallback = crypto.subtle ? undefined : (await import("js-sha256")).sha256;
  const hash = (value: unknown) => fallback ? fallback(JSON.stringify(value)) : hashWithWebCrypto(value);
  const payload = await Promise.all(orders.map(async ({ items, ...order }) => ({
    ...order,
    row_hash: await hash(order),
    items: await Promise.all(items.map(async item => ({
      ...item,
      row_hash: await hash(item.external_item_id ? ['external_item_id', item.external_item_id] : item),
    }))),
  })));
  const params = {
    p_request_id: requestId, p_channel: channel, p_file_name: file.name.slice(0, 255), p_file_size: file.size,
    p_rows: rowCount, p_skipped: skipped, p_orders: payload,
  };
  let result = await supabase.rpc('import_marketplace_atomic', params);
  // A lost response does not tell us whether PostgreSQL committed. Retry the same request ID once.
  if (result.error && (!result.error.code || result.status >= 500)) {
    result = await supabase.rpc('import_marketplace_atomic', params);
  }
  if (!result.error) return result.data as ImportCounts;
  if (result.error.code === 'PGRST202' || result.error.code === '42883') {
    throw new Error('Impor belum tersedia. Skema marketplace atomic perlu diterapkan oleh pengelola database.');
  }
  if (result.error.code === '42501') throw new Error('Akses admin diperlukan untuk mengimpor data.');
  if (result.error.code === '55000') throw new Error('Pesanan masih terkunci di batch lama. Periksa riwayat impor.');
  const reconciliationErrors = [
    'ID pesanan bertabrakan dengan tanggal yang berbeda',
    'Item berubah tanpa identitas baris yang dapat direkonsiliasi',
    'Ekspor tidak mencakup semua ID item pesanan yang sudah tercatat',
    'Identitas permintaan sudah digunakan',
  ];
  if (result.error.code === '22023' && reconciliationErrors.includes(result.error.message)) {
    throw new Error(result.error.message + '. Batch tidak disimpan.');
  }
  if (result.error.code === '22023' || result.error.code === '23514') {
    throw new Error('Data impor tidak valid atau melebihi batas. Batch tidak disimpan.');
  }
  throw new Error('Hasil impor belum dapat dikonfirmasi. Periksa riwayat dan coba lagi dengan file serta pemetaan yang sama.');
}
