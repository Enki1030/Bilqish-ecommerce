import Papa from 'papaparse';

export type SheetCell = string | number | null;
export interface ReportSheet {
  name: string;
  rows: SheetCell[][];
}

export async function buildExcelReport(sheets: ReportSheet[]) {
  const { default: writeExcelFile } = await import('write-excel-file/universal');
  return writeExcelFile(sheets.map(({ name, rows }) => {
    const widths: number[] = [];
    const data = rows.map((row, index) => row.map((value, column) => {
      const length = value === null ? 0 : String(value).length;
      widths[column] = Math.max(widths[column] ?? 14, Math.min(48, length + 2));
      return value === null ? null : { value, ...(index === 0 && { fontWeight: 'bold' as const }) };
    }));
    return { sheet: name, data, stickyRowsCount: 1, columns: widths.map(width => ({ width })) };
  })).toBlob();
}

function safeCsvCell(cell: SheetCell): SheetCell {
  if (typeof cell !== 'string') return cell;
  const text = cell.replaceAll('\0', '');
  return text.startsWith('\t') || text.startsWith('\r') || /^[=+\-@]/.test(text.trimStart()) ? "'" + text : text;
}

export function buildCsvReport(rows: SheetCell[][]): string {
  return '\uFEFF' + Papa.unparse(rows.map(row => row.map(safeCsvCell)));
}

export function downloadReport(content: BlobPart, fileName: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadExcelReport(sheets: ReportSheet[], name: string) {
  const data = await buildExcelReport(sheets);
  downloadReport(data, `${name}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}
