// @ts-check
/**
 * Builds CSV text (RFC 4180 quoting). Starts with a byte-order mark so Excel
 * opens accented names correctly.
 * @param {readonly string[]} header
 * @param {readonly (readonly (string | number | boolean | null | undefined)[])[]} rows
 */
export function toCsv(header, rows) {
  /** @param {string | number | boolean | null | undefined} v */
  const cell = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [header, ...rows].map((r) => r.map(cell).join(','));
  return '﻿' + lines.join('\r\n') + '\r\n';
}
