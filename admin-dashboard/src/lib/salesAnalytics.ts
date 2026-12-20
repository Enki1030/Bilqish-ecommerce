import { channels } from './marketplace';
import type { Channel } from './marketplace';
import { supabase } from './supabase';
import { collectPages, jakartaDay, productSubtotalLabel } from './financialMetrics';

export type SalesChannel = Channel | 'website';
export const salesChannels = { ...channels, website: 'Website' };
export const marketplaceChannels = Object.keys(channels) as Channel[];
export type Metric = 'sales' | 'completed' | 'units';
export type Bucket = 'day' | 'week' | 'month';

export const metrics = { sales: productSubtotalLabel, completed: 'Pesanan selesai', units: 'Pasang terjual' };
export const DAY = 86_400_000;
const dayLabel = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const monthLabel = new Intl.DateTimeFormat('id-ID', { month: 'short', year: 'numeric', timeZone: 'UTC' });

export function chartPeriod(day: string, bucket: Bucket) {
  return (bucket === 'month' ? monthLabel : dayLabel).format(new Date(day));
}

export interface Coverage {
  channel: SalesChannel;
  first_day: string;
  last_day: string;
}

export interface SalesValues {
  sales: number;
  completed: number;
  units: number;
}

export interface TrendPoint extends SalesValues {
  bucket: string;
}

export interface ProductSales {
  channel: SalesChannel;
  product: string;
  sku: string | null;
  variation: string | null;
  sales: number;
  units: number;
}

export interface SalesReport {
  totals: SalesValues & { cancelled: number; returned: number; other: number; returned_units: number; payments: number | null; payment_orders: number };
  costs?: { total_lines: number; covered_lines: number; estimated_lines: number; gross_profit: number | null };
  trend: TrendPoint[];
  channels: (SalesValues & { channel: SalesChannel })[];
  products: ProductSales[];
}

export function isoDay(date: Date) {
  return date.toISOString().slice(0, 10);
}

export function offsetDay(day: string, amount: number) {
  return isoDay(new Date(Date.parse(day) + amount * DAY));
}

export function currentJakartaDay() {
  return jakartaDay(Date.now());
}

export function rangeDays(from: string, to: string) {
  return (Date.parse(to) - Date.parse(from)) / DAY + 1;
}

export function trendBucket(days: number): Bucket {
  if (days <= 45) return 'day';
  return days <= 180 ? 'week' : 'month';
}

export function completeTrend(rows: TrendPoint[], from: string, to: string, bucket: Bucket) {
  const first = new Date(from);
  const end = Date.parse(to);
  if (bucket === 'week') first.setUTCDate(first.getUTCDate() - (first.getUTCDay() + 6) % 7);
  if (bucket === 'month') first.setUTCDate(1);
  const map = new Map(rows.map(row => [row.bucket, row]));
  const filled: TrendPoint[] = [];
  while (first.getTime() <= end) {
    const key = isoDay(first);
    filled.push(map.get(key) ?? { bucket: key, sales: 0, units: 0, completed: 0 });
    if (bucket === 'month') first.setUTCMonth(first.getUTCMonth() + 1);
    else first.setUTCDate(first.getUTCDate() + (bucket === 'week' ? 7 : 1));
  }
  return filled;
}

export async function getSalesCoverage(signal: AbortSignal, dashboard = false): Promise<Coverage[]> {
  const { data, error } = await supabase.rpc(dashboard ? 'dashboard_sales_coverage' : 'analytics_sales_coverage').abortSignal(signal);
  if (error) throw error;
  return data as Coverage[];
}

async function readLegacyWebsiteReport(from: string, to: string, bucket: Bucket, signal: AbortSignal): Promise<SalesReport> {
  const orders = await collectPages((first, last) => supabase.from('orders')
    .select('status,created_at,total_amount,payment_status,order_items(product_name,price,quantity)')
    .gte('created_at', from + 'T00:00:00+07:00')
    .lt('created_at', offsetDay(to, 1) + 'T00:00:00+07:00')
    .order('created_at').order('id').range(first, last).abortSignal(signal));
  const totals: SalesReport['totals'] = {
    sales: 0, completed: 0, units: 0, cancelled: 0, returned: 0, other: 0,
    returned_units: 0, payments: null, payment_orders: 0,
  };
  const trend = completeTrend([], from, to, bucket);
  const points = new Map(trend.map(point => [point.bucket, point]));
  const products = new Map<string, ProductSales>();
  for (const order of orders) {
    const status = String(order.status ?? '').trim().toLowerCase();
    if (/batal|cancel/.test(status)) {
      totals.cancelled++;
      continue;
    }
    if (/refund|retur|dikembalikan|pengembalian/.test(status)) {
      totals.returned++;
      continue;
    }
    if (!websiteCompleteStatuses.has(status)) {
      totals.other++;
      continue;
    }
    const day = new Date(jakartaDay(order.created_at));
    if (bucket === 'month') day.setUTCDate(1);
    if (bucket === 'week') day.setUTCDate(day.getUTCDate() - (day.getUTCDay() + 6) % 7);
    const point = points.get(isoDay(day));
    totals.completed++;
    if (point) point.completed++;
    if (order.payment_status === 'paid' && order.total_amount != null) {
      totals.payments = (totals.payments ?? 0) + Number(order.total_amount);
      totals.payment_orders++;
    }
    for (const line of order.order_items) {
      const units = Number(line.quantity);
      const sales = Number(line.price) * units;
      totals.units += units;
      totals.sales += sales;
      if (point) {
        point.units += units;
        point.sales += sales;
      }
      const product = String(line.product_name ?? '').trim() || 'Produk tanpa nama';
      const key = product.toLowerCase();
      const item = products.get(key) ?? { channel: 'website', product, sku: null, variation: null, units: 0, sales: 0 };
      item.units += units;
      item.sales += sales;
      products.set(key, item);
    }
  }
  const channels: SalesReport['channels'] = orders.length
    ? [{ channel: 'website', sales: totals.sales, units: totals.units, completed: totals.completed }]
    : [];
  return { totals, channels, trend, products: [...products.values()] };
}

const websiteCompleteStatuses = new Set([
  'selesai', 'pesanan selesai', 'completed', 'complete', 'order completed', 'delivered',
  'diterima', 'pesanan diterima', 'diterima pembeli', 'berhasil', 'order complete',
]);

export async function getSalesReport(selected: SalesChannel[], from: string, to: string, bucket: Bucket, signal: AbortSignal, dashboard = false) {
  const { data, error } = await supabase.rpc(dashboard ? 'dashboard_sales_report' : 'analytics_sales_report', {
    p_channels: selected, p_from: from, p_to: to, p_bucket: bucket,
  }).abortSignal(signal);
  if (error) {
    if (!dashboard && selected.length === 1 && selected[0] === 'website' && ['PGRST202', '42883'].includes(error.code)) {
      return readLegacyWebsiteReport(from, to, bucket, signal);
    }
    throw error;
  }
  const report = data as SalesReport;
  return { ...report, trend: completeTrend(report.trend, from, to, bucket) };
}

export function analyticsError(error: unknown) {
  const code = typeof error === 'object' && error && 'code' in error ? error.code : '';
  if (code === 'PGRST202' || code === '42883' || code === '42703') {
    return 'Analitik belum tersedia. Di proyek Supabase yang sama, jalankan marketplace-phase1.sql terlebih dahulu, lalu marketplace-analytics-phase2.sql.';
  }
  return 'Data analitik gagal dimuat. Periksa koneksi dan akses admin, lalu coba lagi.';
}
