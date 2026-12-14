// @ts-check
/**
 * Offline support: registers the service worker (sw.js) and reports how far it got, so
 * a device without developer tools (e.g. an iPad) can show on screen why the app would
 * not start offline.
 *
 * Background: the service worker is a background script that keeps a copy of the app's
 * files ("installing" downloads them all; only then does it become "active"). Browsers
 * allow it only on https:// pages and on localhost. On an iPad, the home-screen app has
 * its own storage, separate from Safari, so its worker installs on the app's first
 * online launch.
 */

/** Cache names start with this; must match CACHE_PREFIX in sw.js (a worker can't export to a page). */
export const CACHE_PREFIX = 'spin-and-win-';

/** sessionStorage key for the last problem seen (survives a reload, not a relaunch). */
const ERROR_KEY = 'spinwin.swLastError';

/** @param {string | null} text */
function setLastError(text) {
  if (text) sessionStorage.setItem(ERROR_KEY, `${new Date().toLocaleTimeString()}: ${text}`);
  else sessionStorage.removeItem(ERROR_KEY);
}

/** @param {unknown} err */
const describe = (err) => (err instanceof Error ? `${err.name}: ${err.message}` : String(err));

/**
 * Notes when a worker's install fails. The worker itself also sends the reason (see the
 * message listener below); this is the fallback when no message arrives.
 * @param {ServiceWorker | null} worker
 * @returns {Promise<'activated' | 'redundant' | 'timeout' | 'none'>}
 */
function watchWorker(worker) {
  if (!worker) return Promise.resolve('none');
  if (worker.state === 'activated') return Promise.resolve('activated');
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve('timeout'), 60_000);
    worker.addEventListener('statechange', () => {
      if (worker.state === 'activated' || worker.state === 'redundant') {
        clearTimeout(timer);
        // "redundant" before ever activating means the install step failed.
        if (worker.state === 'redundant' && !sessionStorage.getItem(ERROR_KEY)) setLastError('the offline copy could not be saved (no details)');
        resolve(worker.state);
      }
    });
  });
}

/** Starts offline support. Safe to call before anything else has loaded. */
export function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (new URLSearchParams(location.search).has('nosw')) return;

  // Messages from the worker, e.g. which file failed to download during install.
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.type === 'sw-install-failed') setLastError(String(e.data.error));
  });
  // Messages to a page the worker doesn't control yet are held until this is called.
  navigator.serviceWorker.startMessages?.();

  navigator.serviceWorker.register('./sw.js')
    .then((reg) => {
      watchWorker(reg.installing);
      reg.addEventListener('updatefound', () => watchWorker(reg.installing));
    })
    .catch((err) => {
      console.warn('Service worker not registered:', err);
      setLastError(`registering the service worker failed: ${describe(err)}`);
    });
}

/**
 * Raw facts about this browser, shown when offline use isn't working so they can be
 * read off a device without developer tools.
 * @typedef {object} OfflineEnvironment
 * @property {boolean} secure  the page counts as secure (https:// or localhost); required
 * @property {boolean} swApi  navigator.serviceWorker exists
 * @property {boolean} cacheApi  window.caches exists
 * @property {boolean} standalone  running as a home-screen / installed app, not a browser tab
 * @property {string} userAgent  the browser's self-description (name, version, OS)
 */

/** @returns {OfflineEnvironment} */
export function getOfflineEnvironment() {
  return {
    secure: window.isSecureContext,
    swApi: 'serviceWorker' in navigator,
    cacheApi: 'caches' in window,
    standalone: matchMedia('(display-mode: standalone)').matches
      || /** @type {Navigator & { standalone?: boolean }} */ (navigator).standalone === true, // the latter: older iOS
    userAgent: navigator.userAgent,
  };
}

/**
 * @typedef {object} OfflineStatus
 * @property {boolean} supported  the browser allows service workers here
 * @property {'active' | 'installing' | 'waiting' | 'none'} worker
 * @property {boolean} controlled  the worker answers this page's requests
 * @property {{ name: string, files: number }[]} caches  this app's offline copies
 * @property {string | null} lastError
 * @property {boolean} ready  an active worker with a saved copy: the app will start offline
 */

/** @returns {Promise<OfflineStatus>} */
export async function getOfflineStatus() {
  const supported = 'serviceWorker' in navigator && 'caches' in window;
  const lastError = sessionStorage.getItem(ERROR_KEY);
  if (!supported) return { supported, worker: 'none', controlled: false, caches: [], lastError, ready: false };
  const reg = await navigator.serviceWorker.getRegistration();
  const worker = reg?.active ? 'active' : reg?.installing ? 'installing' : reg?.waiting ? 'waiting' : 'none';
  const names = (await caches.keys()).filter((n) => n.startsWith(CACHE_PREFIX));
  const list = await Promise.all(names.map(async (name) => ({ name, files: (await (await caches.open(name)).keys()).length })));
  return {
    supported,
    worker,
    controlled: !!navigator.serviceWorker.controller,
    caches: list,
    lastError,
    ready: worker === 'active' && list.some((c) => c.files > 0),
  };
}

/**
 * Tries the install again (e.g. after a failed download) and waits for the outcome.
 * @returns {Promise<void>}
 */
export async function retryOfflineSetup() {
  if (!('serviceWorker' in navigator)) return;
  setLastError(null);
  try {
    let reg = await navigator.serviceWorker.getRegistration();
    if (reg) await reg.update(); // re-downloads sw.js; installs again if there is no active worker or it changed
    else reg = await navigator.serviceWorker.register('./sw.js');
    await watchWorker(reg.installing ?? reg.waiting ?? reg.active);
  } catch (err) {
    setLastError(`retry failed: ${describe(err)}`);
  }
}
