import Papa from 'papaparse';
import { useEffect, useRef } from 'react';
export async function parseCSV(file, headers, limit) {
  if (!file || file.size > 1000000) throw Error('Choose a CSV file up to 1 MB.');
  const result = Papa.parse(await file.text(), {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (h) => h.trim().toLowerCase(),
    transform: (v) => v.trim(),
    delimiter: ',',
  });
  const missing = headers.filter((h) => !result.meta.fields?.includes(h));
  if (missing.length) throw Error('Missing columns in ' + file.name + ' — ' + missing.join(', '));
  if (result.errors.length) throw Error(file.name + ' — ' + result.errors[0].message);
  if (!result.data.length || result.data.length > limit)
    throw Error('Expected 1 to ' + limit + ' records.');
  return result.data;
}
export function download(name, content, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export const csv = (name, rows) => download(name, Papa.unparse(rows, { escapeFormulae: true }));
export async function api(path, method = 'GET', body) {
  const res = await fetch('/api/' + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw Object.assign(Error(data.error || 'Please retry.'), { status: res.status });
  return data;
}
export function useDialog(onClose) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return {
    ref,
    onCancel: (e) => {
      e.preventDefault();
      // Escape should dismiss only the topmost dialog, including React portals.
      e.stopPropagation();
      onClose();
    },
    onClick: (e) => {
      if (e.target === ref.current) onClose();
    },
  };
}
