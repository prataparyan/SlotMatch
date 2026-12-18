import { parseCSV } from './utils.js';

function cell(value) {
  if (value instanceof Date) return value.toISOString().slice(11, 16);
  if (typeof value === 'number' && value > 0 && value < 1) {
    const mins = Math.round(value * 1440);
    if (mins % 30 === 0)
      return (
        String(Math.floor(mins / 60)).padStart(2, '0') + ':' + String(mins % 60).padStart(2, '0')
      );
  }
  return String(value ?? '').trim();
}
export async function readSheet(file, headers, singleSheet = false) {
  if (!file?.size || file.size > 1000000) throw Error('Choose a CSV or XLSX file up to 1 MB.');
  if (/\.csv$/i.test(file.name)) return parseCSV(file, headers, 2000);
  if (!/\.xlsx$/i.test(file.name)) throw Error('Use a CSV or XLSX file.');
  const { default: workbook, readSheet: readExcel } = await import('read-excel-file/browser');
  const result = await (singleSheet ? workbook(file) : readExcel(file)).catch(() => {
    throw Error(
      'Could not read ' + file.name + '. Save it as an Excel workbook (.xlsx) and retry.',
    );
  });
  if (singleSheet && result.length !== 1)
    throw Error('Use a separate workbook with one worksheet for each college.');
  const [first, ...data] = singleSheet ? result[0].data : result;
  const keys = (first || []).map((s) => cell(s).toLowerCase());
  const missing = headers.filter((h) => !keys.includes(h));
  if (missing.length) throw Error('Missing columns in ' + file.name + ' — ' + missing.join(', '));
  const nonempty = keys.filter(Boolean);
  if (new Set(nonempty).size !== nonempty.length) throw Error('Use unique column names.');
  const rows = data.filter((row) => row.some((v) => cell(v) !== ''));
  if (!rows.length || rows.length > 2000) throw Error('Expected 1 to 2,000 records.');
  return rows.map((row) => Object.fromEntries(keys.map((key, i) => [key, cell(row[i])])));
}
