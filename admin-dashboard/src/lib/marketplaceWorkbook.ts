import readExcelFile from 'read-excel-file/universal-single-thread';
import { Unzip, UnzipInflate, zipSync } from 'fflate';
import { CSV_MAX_ROWS } from './marketplaceCsv';
import type { MarketplaceCsv } from './marketplaceCsv';

const MAX_EXPANDED_BYTES = 24 * 1024 * 1024;
const CHUNK_BYTES = 16 * 1024;

function boundedWorkbook(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  let total = 0;
  const entries: Record<string, Uint8Array> = Object.create(null);
  const names = new Set<string>();
  const unzip = new Unzip(entry => {
    if (names.size >= 256 || names.has(entry.name) || (entry.originalSize ?? 0) > MAX_EXPANDED_BYTES - total) {
      throw new Error('Isi workbook terlalu besar atau struktur XLSX tidak valid.');
    }
    names.add(entry.name);
    const parts: Uint8Array[] = [];
    let size = 0;
    entry.ondata = (error, chunk, final) => {
      if (error) throw error;
      total += chunk.length;
      if (total > MAX_EXPANDED_BYTES) throw new Error('Isi XLSX melebihi 24 MB setelah diekstrak.');
      parts.push(chunk);
      size += chunk.length;
      if (final) {
        const value = new Uint8Array(size);
        let offset = 0;
        for (const part of parts) {
          value.set(part, offset);
          offset += part.length;
        }
        entries[entry.name] = value;
      }
    };
    entry.start();
  });
  unzip.register(UnzipInflate);
  for (let start = 0; start < bytes.length; start += CHUNK_BYTES) {
    unzip.push(bytes.subarray(start, start + CHUNK_BYTES), start + CHUNK_BYTES >= bytes.length);
  }
  if (!entries['[Content_Types].xml'] || !entries['xl/workbook.xml'] || Object.keys(entries).length !== names.size) {
    throw new Error('Struktur XLSX tidak valid.');
  }
  const decode = new TextDecoder('utf-8', { fatal: true });
  for (const [name, entry] of Object.entries(entries)) {
    if (!name.startsWith('xl/worksheets/') || !name.endsWith('.xml')) continue;
    const xml = decode.decode(entry);
    if (xml.includes('\0')) throw new Error('Struktur XLSX tidak valid.');
    if (/<(?:[\w.-]+:)?f(?=[\s/>])/u.test(xml)) {
      throw new Error('Sheet impor mengandung formula. Simpan sebagai nilai sebelum mengimpor.');
    }
    for (const [, column, row] of xml.matchAll(/<(?:[\w.-]+:)?c\b[^>]*?\br\s*=\s*["']([A-Z]+)(\d+)["']/gu)) {
      const position = [...column].reduce((total, char) => total * 26 + char.charCodeAt(0) - 64, 0);
      if (position > 256 || Number(row) > CSV_MAX_ROWS + 1) {
        throw new Error('Workbook melebihi 256 kolom atau 5.000 baris data.');
      }
    }
  }
  return new Uint8Array(zipSync(entries, { level: 0 }));
}

type WorkbookCell = string | number | boolean | Date | null;

function textValue(value: WorkbookCell): string {
  if (value == null) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 19);
  return String(value).trim();
}

export async function parseMarketplaceWorkbook(buffer: ArrayBuffer): Promise<MarketplaceCsv> {
  const sheets = await readExcelFile(boundedWorkbook(new Uint8Array(buffer)));
  const sheet = sheets.find(candidate => candidate.sheet.trim().toLowerCase() === 'orders') ?? sheets[0];
  if (!sheet) throw new Error('Workbook tidak berisi sheet yang bisa dibaca.');
  const records: string[][] = [];
  let width = 0;
  for (const row of sheet.data) {
    if (row.length > 256) throw new Error('Workbook melebihi 256 kolom.');
    const values = row.map(textValue);
    if (values.some(value => value.length > 1000)) throw new Error('Workbook mengandung sel yang melebihi 1.000 karakter.');
    if (!values.some(Boolean)) continue;
    if (records.length >= CSV_MAX_ROWS + 1) throw new Error('Workbook melebihi 5.000 baris data.');
    width = Math.max(width, values.length);
    records.push(values);
  }
  const [headers, ...rows] = records.map(row => Array.from({ length: width }, (_, index) => row[index] ?? ''));
  if (!headers || !rows.length) throw new Error('Workbook harus berisi header dan baris data.');
  return { headers, rows, delimiter: '', sheet: sheet.sheet };
}
