import type { SheetRow } from '../shared.ts';
import { parseCSV } from './utils.ts';

function cell(value: unknown, column?: string) {
  if (value instanceof Date) {
    const stamp = value.toISOString();
    return column === 'interview_date' || column === 'date'
      ? stamp.slice(0, 10)
      : stamp.slice(11, 16);
  }
  if (typeof value === 'number' && value > 0 && value < 1) {
    const mins = Math.round(value * 1440);
    if (mins % 30 === 0)
      return (
        String(Math.floor(mins / 60)).padStart(2, '0') + ':' + String(mins % 60).padStart(2, '0')
      );
  }
  return String(value ?? '').trim();
}
export async function readSheet(
  file: FormDataEntryValue | null,
  headers: string[],
  singleSheet = false,
): Promise<SheetRow[]> {
  if (!file || typeof file === 'string' || !file.size || file.size > 1000000)
    throw Error('Choose a CSV or XLSX file up to 1 MB.');
  if (/\.csv$/i.test(file.name)) return parseCSV(file, headers, 2000);
  if (!/\.xlsx$/i.test(file.name)) throw Error('Use a CSV or XLSX file.');
  const { default: workbook, readSheet: readExcel } = await import('read-excel-file/browser');
  const invalid = (): never => {
    throw Error(
      'Could not read ' + file.name + '. Save it as an Excel workbook (.xlsx) and retry.',
    );
  };
  const sheets = singleSheet ? await workbook(file).catch(invalid) : null;
  if (sheets && sheets.length !== 1)
    throw Error('Use a separate workbook with one worksheet for each college.');
  const [first, ...data] = sheets ? sheets[0].data : await readExcel(file).catch(invalid);
  const keys = (first || []).map((s) => cell(s).toLowerCase());
  const missing = headers.filter((h) => !keys.includes(h));
  if (missing.length) throw Error('Missing columns in ' + file.name + ' — ' + missing.join(', '));
  const nonempty = keys.filter(Boolean);
  if (new Set(nonempty).size !== nonempty.length) throw Error('Use unique column names.');
  const rows = data.filter((row) => row.some((v) => cell(v) !== ''));
  if (!rows.length || rows.length > 2000) throw Error('Expected 1 to 2,000 records.');
  return rows.map((row) => Object.fromEntries(keys.map((key, i) => [key, cell(row[i], key)])));
}
