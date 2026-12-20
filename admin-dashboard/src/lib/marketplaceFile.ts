import { CSV_MAX_SIZE, readMarketplaceCsv } from './marketplaceCsv';
import type { MarketplaceCsv } from './marketplaceCsv';

export async function readMarketplaceFile(file: File): Promise<MarketplaceCsv> {
  if (/\.csv$/i.test(file.name)) return readMarketplaceCsv(file);
  if (!/\.xlsx$/i.test(file.name)) throw new Error('Pilih file XLSX atau CSV.');
  if (file.size === 0 || file.size > CSV_MAX_SIZE) throw new Error('Ukuran file harus antara 1 byte dan 5 MB.');
  const bytes = await file.arrayBuffer();
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./marketplaceWorkbook.worker.ts', import.meta.url), { type: 'module' });
    const stop = () => {
      window.clearTimeout(timeout);
      worker.terminate();
    };
    const timeout = window.setTimeout(() => {
      stop();
      reject(new Error('Workbook terlalu lama diproses. Coba pilih file yang lebih kecil.'));
    }, 15_000);
    worker.onmessage = (event: MessageEvent<{ data?: MarketplaceCsv; error?: string }>) => {
      stop();
      if (event.data.data) resolve(event.data.data);
      else reject(new Error(event.data.error ?? 'Workbook tidak dapat dibaca.'));
    };
    worker.onerror = () => {
      stop();
      reject(new Error('Workbook tidak dapat dibaca.'));
    };
    worker.postMessage(bytes, [bytes]);
  });
}
