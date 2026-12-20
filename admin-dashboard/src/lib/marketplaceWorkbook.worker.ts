import { parseMarketplaceWorkbook } from './marketplaceWorkbook';

self.onmessage = async (event: MessageEvent<ArrayBuffer>) => {
  try {
    self.postMessage({ data: await parseMarketplaceWorkbook(event.data) });
  } catch (error) {
    self.postMessage({ error: error instanceof Error && /^(Workbook|Sheet impor|Struktur XLSX|Isi (XLSX|workbook))/.test(error.message)
      ? error.message : 'Workbook tidak dapat dibaca. Pilih file XLSX yang valid.' });
  }
};
