// @ts-check
/**
 * A tiny "hash router". The part of the URL after # (e.g. #/admin/events/ev_123) picks
 * the screen. Changing the hash doesn't reload the page; the browser fires a
 * "hashchange" event instead, and the Back button works for free.
 */

/** @typedef {'game' | 'dashboard' | 'events' | 'eventSetup' | 'history' | 'catalog' | 'themes' | 'themeEditor' | 'settings' | 'resetPin'} RouteName */
/** @typedef {{ name: RouteName, params: Record<string, string>, path: string }} Route */

/** @type {[string, RouteName][]} */
const ROUTES = [
  ['/', 'game'],
  ['/admin', 'dashboard'],
  ['/admin/events', 'events'],
  ['/admin/events/:id', 'eventSetup'],
  ['/admin/history/:id', 'history'],
  ['/admin/catalog', 'catalog'],
  ['/admin/themes', 'themes'],
  ['/admin/themes/:id', 'themeEditor'],
  ['/admin/settings', 'settings'],
  ['/reset-pin', 'resetPin'],
];

/**
 * @param {string} hash e.g. "#/admin/events/ev_1"
 * @returns {Route}
 */
export function parseRoute(hash) {
  const path = (hash.replace(/^#/, '') || '/').split('?')[0].replace(/\/+$/, '') || '/';
  const parts = path.split('/');
  for (const [pattern, name] of ROUTES) {
    const pp = pattern.split('/');
    if (pp.length !== parts.length) continue;
    /** @type {Record<string, string>} */
    const params = {};
    const ok = pp.every((seg, i) => {
      if (seg.startsWith(':')) {
        params[seg.slice(1)] = decodeURIComponent(parts[i]);
        return true;
      }
      return seg === parts[i];
    });
    if (ok) return { name, params, path };
  }
  return { name: 'game', params: {}, path: '/' };
}

/** @param {string} path e.g. "/admin" */
export function navigate(path) {
  const target = '#' + path;
  if (location.hash === target) window.dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = target;
}

/** @param {Route} r */
export function isAdminRoute(r) {
  return r.path.startsWith('/admin');
}
