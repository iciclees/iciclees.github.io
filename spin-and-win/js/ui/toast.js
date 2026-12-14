// @ts-check
import { h } from './dom.js';

/** @type {HTMLElement | null} */
let host = null;

/**
 * Shows a short message at the bottom of the screen for a few seconds.
 * @param {string} message
 * @param {'info' | 'success' | 'error'} [kind]
 * @param {number} [ms]
 */
export function toast(message, kind = 'info', ms = 3200) {
  if (!host || !host.isConnected) {
    host = h('div', { class: 'toast-host', role: 'status', 'aria-live': 'polite' });
    document.body.appendChild(host);
  }
  const el = h('div', { class: `toast ${kind}` }, message);
  host.appendChild(el);
  while (host.children.length > 3) host.firstElementChild?.remove(); // keep the pile short
  setTimeout(() => el.classList.add('leaving'), ms);
  setTimeout(() => el.remove(), ms + 400);
}

/**
 * Runs an async action and shows its error (if any) as a toast instead of failing silently.
 * @template T
 * @param {() => Promise<T>} fn
 * @param {string} [successMessage]
 * @returns {Promise<T | undefined>}
 */
export async function guard(fn, successMessage) {
  try {
    const r = await fn();
    if (successMessage) toast(successMessage, 'success');
    return r;
  } catch (err) {
    console.error(err);
    toast(err instanceof Error ? err.message : String(err), 'error', 5000);
    return undefined;
  }
}
