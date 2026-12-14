// @ts-check
/**
 * Saves data as a file. Browsers have no "Save as" API for pages, so the usual trick
 * is to make an invisible <a download> link to an in-memory "blob URL" and click it.
 * On iPad Safari this opens the share/save sheet.
 * @param {string} filename
 * @param {Blob | string} data
 * @param {string} [mime]
 */
export function downloadFile(filename, data, mime = 'application/octet-stream') {
  const blob = typeof data === 'string' ? new Blob([data], { type: mime }) : data;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/**
 * Lets the user choose a file, resolving with it (or null if they cancel).
 * @param {string} accept e.g. '.json,application/json'
 * @returns {Promise<File | null>}
 */
export function pickFile(accept) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null));
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}

/** Today's date as YYYY-MM-DD, for file names. */
export function dateStamp() {
  const d = new Date();
  const p = (/** @type {number} */ n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
