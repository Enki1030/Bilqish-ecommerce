import Papa from 'papaparse';

export const CSV_MAX_SIZE = 5 * 1024 * 1024;
export const CSV_MAX_ROWS = 5000;

export const csvFields = {
  id: ['ID pesanan', 'No. Pesanan', 'Order ID', 'Kode Pesanan', 'Order Number', 'Nomor Invoice', 'Nomor Invoice Pesanan'],
  date: ['Tanggal pesanan', 'Waktu Pesanan Dibuat', 'Order Date', 'Created At', 'Order Created Time', 'Waktu Transaksi', 'Tanggal Transaksi'],
  status: ['Status pesanan', 'Order Status'],
  itemId: ['Order Item ID', 'Order Line ID', 'ID Item Pesanan'],
  product: ['Nama produk', 'Product Name', 'Item Name', 'Nama Barang', 'SKU Name'],
  sku: ['Nomor Referensi SKU', 'SKU', 'Seller SKU', 'Kode Produk', 'SKU Induk'],
  variation: ['Variasi', 'Variation', 'Option', 'Nama Variasi'],
  quantity: ['Jumlah', 'Quantity', 'Qty'],
  returned: ['Jumlah retur', 'Returned quantity', 'Jumlah Pengembalian'],
  unitPrice: ['Harga satuan', 'Unit Price', 'Price', 'Harga Setelah Diskon', 'SKU Unit Original Price'],
  lineTotal: ['Subtotal Pesanan', 'Total harga produk', 'Subtotal', 'Line Total', 'SKU Subtotal After Discount'],
  orderTotal: ['Total pembayaran', 'Pembayaran Pembeli', 'Buyer Payment', 'Amount Paid by Buyer'],
  payment: ['Metode pembayaran', 'Payment Method'],
  courier: ['Kurir', 'Shipping Courier', 'Logistics', 'Opsi Pengiriman'],
  returnStatus: ['Status retur', 'Status Pembatalan/ Pengembalian', 'Return Status'],
} as const;

export type CsvField = keyof typeof csvFields;
export type CsvMapping = Partial<Record<CsvField, number>>;
export const requiredFields: CsvField[] = ['id', 'date', 'product', 'quantity'];

export interface MarketplaceItem {
  external_item_id: string | null;
  product_name: string;
  sku: string | null;
  variation: string | null;
  quantity: number;
  returned_quantity: number | null;
  unit_price: number;
  line_total: number;
}

export interface MarketplaceOrder {
  external_order_id: string;
  order_date: string;
  external_order_status: string | null;
  payment_method: string | null;
  shipping_courier: string | null;
  order_total: number;
  payment_total: number | null;
  return_status: string | null;
  items: MarketplaceItem[];
}

export interface MarketplaceCsv {
  headers: string[];
  rows: string[][];
  delimiter: string;
  sheet?: string;
}

const normalizeHeader = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');

export function detectMapping(headers: string[]): CsvMapping {
  const normalized = headers.map(normalizeHeader);
  const mapping: CsvMapping = {};
  for (const field of Object.keys(csvFields) as CsvField[]) {
    for (const alias of csvFields[field]) {
      const match = normalized.indexOf(normalizeHeader(alias));
      if (match >= 0) {
        mapping[field] = match;
        break;
      }
    }
  }
  return mapping;
}

export async function readMarketplaceCsv(file: File): Promise<MarketplaceCsv> {
  if (!/\.csv$/i.test(file.name)) throw new Error('Pilih file dengan ekstensi .csv.');
  if (file.size === 0 || file.size > CSV_MAX_SIZE) throw new Error('Ukuran file harus antara 1 byte dan 5 MB.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff) || bytes.includes(0)) {
    throw new Error('File terdeteksi sebagai UTF-16 atau biner. Simpan ulang CSV sebagai UTF-8.');
  }

  let content: string;
  try {
    content = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error('Encoding CSV tidak valid. Simpan ulang sebagai UTF-8.');
  }

  return new Promise((resolve, reject) => {
    const records: string[][] = [];
    let delimiter = '';
    Papa.parse<string[]>(content, {
      worker: true,
      delimitersToGuess: [',', ';', '\t'],
      skipEmptyLines: 'greedy',
      chunkSize: 128 * 1024,
      chunk: (result: Papa.ParseResult<string[]>, parser: Papa.Parser) => {
        if (result.errors.length || ![',', ';', '\t'].includes(result.meta.delimiter)) {
          reject(new Error('Struktur CSV rusak atau pemisah kolom tidak dikenali.'));
          parser.abort();
          return;
        }
        delimiter = result.meta.delimiter;
        for (const row of result.data) {
          if (records.length >= CSV_MAX_ROWS + 1 || row.some(cell => cell.length > 1000)) {
            reject(new Error(records.length >= CSV_MAX_ROWS + 1 ? 'CSV melebihi 5.000 baris data.' : 'CSV mengandung sel yang melebihi 1.000 karakter.'));
            parser.abort();
            return;
          }
          records.push(row.map(cell => cell.trim()));
        }
      },
      complete: () => {
        const [headers, ...rows] = records;
        if (!headers?.length || !rows.length) {
          reject(new Error('CSV harus berisi header dan setidaknya satu baris data.'));
          return;
        }
        resolve({ headers, rows, delimiter });
      },
      error: () => reject(new Error('File CSV tidak dapat dibaca.')),
    });
  });
}

// Tanggal tanpa offset diinterpretasikan sebagai WIB (UTC+07:00).
function parseOrderDate(value: string): string | null {
  const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?)?$/;
  const local = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?: (\d{1,2}):(\d{2})(?::(\d{2}))?)?$/;
  const match = value.match(iso) ?? value.match(local);
  if (!match) return null;
  const [, first, second, third, hour = '0', minute = '0', seconds = '0'] = match;
  const yearFirst = first.length === 4;
  const [year, month, day] = [Number(yearFirst ? first : third), Number(second), Number(yearFirst ? third : first)];
  const naive = new Date(Date.UTC(year, month - 1, day, Number(hour), Number(minute), Number(seconds)));
  if (year < 1900 || naive.getUTCFullYear() !== year || naive.getUTCMonth() !== month - 1 || naive.getUTCDate() !== day ||
    Number(hour) > 23 || Number(minute) > 59 || Number(seconds) > 59) return null;
  return new Date(naive.getTime() - 7 * 60 * 60 * 1000).toISOString();
}

// Gunakan sen sebagai integer selama menghitung total. Dukung Rp 1.250.000,50
// serta 1,250,000.50 dari ekspor dengan pengaturan bahasa Inggris.
const MAX_CENTS = 99_999_999_999_999;

function readCents(value: string): number | undefined {
  if (!value) return undefined;
  let amount = value.replace(/^(?:Rp\.?|IDR)\s*/i, '');
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(amount)) amount = amount.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(amount)) amount = amount.replace(/,/g, '');
  else amount = amount.replace(',', '.');
  if (!/^\d+(?:\.\d{1,2})?$/.test(amount)) return NaN;
  const [whole, cents = ''] = amount.split('.');
  return Number(whole) * 100 + Number(cents.padEnd(2, '0'));
}

function validCents(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0 && value <= MAX_CENTS;
}

export function prepareMarketplaceRows(csv: MarketplaceCsv, mapping: CsvMapping) {
  const groups = new Map<string, {
    order: MarketplaceOrder; explicitTotal?: number; subtotal: number;
    keys: Map<string, string>; lines: number[]; invalid: boolean;
  }>();
  const errors: number[] = [];
  let duplicates = 0;

  csv.rows.forEach((row, index) => {
    const get = (field: CsvField) => row[mapping[field] ?? -1] ?? '';
    const line = index + 2;
    const id = get('id');
    if (!id || id.length > 128) {
      errors.push(line);
      return;
    }
    const date = parseOrderDate(get('date'));
    const status = get('status') || null;
    const explicitTotal = readCents(get('orderTotal'));
    const quantity = /^\d+$/.test(get('quantity')) ? Number(get('quantity')) : NaN;
    const returnCell = get('returned');
    const returned = returnCell ? (/^\d+$/.test(returnCell) ? Number(returnCell) : NaN) : null;
    const returnStatus = get('returnStatus') || null;
    const unit = readCents(get('unitPrice'));
    const subtotal = readCents(get('lineTotal')) ?? (unit ?? NaN) * quantity;
    const unitCents = unit ?? Math.round(subtotal / quantity);
    const item: MarketplaceItem = {
      external_item_id: get('itemId') || null,
      product_name: get('product'), sku: get('sku') || null, variation: get('variation') || null,
      quantity, returned_quantity: returned, unit_price: unitCents / 100, line_total: subtotal / 100,
    };

    let group = groups.get(id);
    if (!group) {
      group = {
        order: {
          external_order_id: id, order_date: date ?? '', external_order_status: status,
          payment_method: get('payment') || null, shipping_courier: get('courier') || null,
          order_total: 0, payment_total: null, return_status: returnStatus, items: [],
        },
        subtotal: 0, keys: new Map(), lines: [], invalid: false,
      };
      groups.set(id, group);
    }
    group.lines.push(line);
    if (row.length !== csv.headers.length || !date || group.order.order_date !== date || !item.product_name || (item.external_item_id?.length ?? 0) > 128 ||
      (returnStatus && group.order.return_status && returnStatus !== group.order.return_status) ||
      (status && group.order.external_order_status && status !== group.order.external_order_status) ||
      !Number.isInteger(quantity) || quantity < 1 || quantity > 1_000_000 ||
      (returned !== null && (!Number.isInteger(returned) || returned > quantity)) ||
      !validCents(subtotal) || !validCents(unitCents) ||
      (explicitTotal !== undefined && (!validCents(explicitTotal) ||
        (group.explicitTotal !== undefined && group.explicitTotal !== explicitTotal)))) {
      group.invalid = true;
      return;
    }
    group.explicitTotal ??= explicitTotal;
    group.order.external_order_status ??= status;
    group.order.return_status ??= returnStatus;
    group.order.payment_method ??= get('payment') || null;
    group.order.shipping_courier ??= get('courier') || null;
    const signature = JSON.stringify(item);
    const key = item.external_item_id ? 'line:' + item.external_item_id : 'content:' + signature;
    const existing = group.keys.get(key);
    if (existing === undefined) {
      group.keys.set(key, signature);
      group.order.items.push(item);
      group.subtotal += subtotal;
    } else if (existing !== signature) {
      group.invalid = true;
    }
  });

  const orders: MarketplaceOrder[] = [];
  let valid = 0;
  for (const group of groups.values()) {
    const total = group.explicitTotal ?? group.subtotal;
    if (group.invalid || !validCents(total)) {
      errors.push(...group.lines);
      continue;
    }
    group.order.order_total = total / 100;
    group.order.payment_total = group.explicitTotal === undefined ? null : group.explicitTotal / 100;
    duplicates += group.lines.length - group.order.items.length;
    valid += group.order.items.length;
    orders.push(group.order);
  }
  errors.sort((a, b) => a - b);
  return { orders, valid, duplicates, errors };
}
