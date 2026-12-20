export const productSubtotalLabel = 'Subtotal produk selesai';
export const productSubtotalBasis = 'Subtotal item pesanan selesai, sebelum penyesuaian retur parsial.';

export function jakartaDay(value: string | number | Date) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? new Date(date.getTime() + 7 * 3_600_000).toISOString().slice(0, 10) : '';
}

export type FinancialTotals = {
  sales: number; completed: number; payments: number | null; payment_orders: number;
};

export function paymentCoverage(totals: FinancialTotals) {
  return totals.payments == null ? 'unavailable'
    : totals.payment_orders === totals.completed ? 'complete' : 'partial';
}

export function channelSubtotals(website: FinancialTotals, marketplace: FinancialTotals) {
  return { website: website.sales, marketplace: marketplace.sales, combined: website.sales + marketplace.sales };
}

export async function collectPages<T>(read: (first: number, last: number) => PromiseLike<{
  data: T[] | null; error: unknown;
}>, pageSize = 200) {
  const rows: T[] = [];
  let first = 0;
  for (;;) {
    const { data, error } = await read(first, first + pageSize - 1);
    if (error) throw error;
    if (!data) throw new Error('Halaman data tidak tersedia.');
    if (!data.length) return rows;
    rows.push(...data);
    first += data.length;
  }
}
