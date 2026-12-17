import Papa from 'papaparse';
import { useEffect, useRef, useState } from 'react';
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
export function useStore(key, defaults) {
  const [data, set] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(key)) || defaults;
    } catch {
      return defaults;
    }
  });
  const [saved, setSaved] = useState(true);
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(data));
      setSaved(true);
    } catch {
      setSaved(false);
    }
  }, [key, data]);
  return [data, set, saved];
}
export async function request(url, data, signal) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
    signal,
  });
  const result = await res.json();
  if (!res.ok) throw Error(result.error || 'Calculation failed.');
  return result;
}
export function useResult(url, payload) {
  const body = JSON.stringify(payload);
  const [state, set] = useState({});
  // Validate an edit before replacing the last usable data. Retain that response
  // for the next render so a save only invokes the native solver once.
  const pending = useRef(null);
  async function prepare(next) {
    const key = JSON.stringify(next);
    if (state.body === key && state.result) return;
    const result = await request(url, next);
    pending.current = { body: key, result };
  }
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (pending.current?.body === body) {
      set(pending.current);
      pending.current = null;
      return;
    }
    const controller = new AbortController();
    set({ loading: true });
    request(url, JSON.parse(body), controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) set({ body, result });
      })
      .catch((err) => {
        if (!controller.signal.aborted) set({ body, error: err.message });
      });
    return () => controller.abort();
  }, [url, body, retry]);
  return {
    ...(state.body === body ? state : { loading: true }),
    prepare,
    retry: () => setRetry((x) => x + 1),
  };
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
      onClose();
    },
    onClick: (e) => {
      if (e.target === ref.current) onClose();
    },
  };
}
