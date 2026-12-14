// @ts-check
/**
 * App entry point, loaded by index.html as an ES module (`<script type="module">`).
 * ES modules are JavaScript files that `import` from each other, much like C# `using` or
 * Python `import`; the browser fetches each file as needed. They only work over
 * http(s), which is why the app has to be served (serve.py) rather than double-clicked.
 */
import { openAppDb } from './data/db.js';
import { Repo } from './data/repo.js';
import { Gate, renderResetPin } from './admin/gate.js';
import { parseRoute, navigate, isAdminRoute } from './router.js';
import { h, replaceChildren } from './ui/dom.js';
import { toast } from './ui/toast.js';
import * as game from './game/gameScreen.js';
import * as dashboard from './admin/dashboard.js';
import * as events from './admin/events.js';
import * as eventSetup from './admin/eventSetup.js';
import * as history from './admin/history.js';
import * as catalog from './admin/catalog.js';
import * as themes from './admin/themes.js';
import * as themeEditor from './admin/themeEditor.js';
import * as settings from './admin/settings.js';

/** @typedef {import('./router.js').Route} Route */
/** @typedef {import('./router.js').RouteName} RouteName */

/**
 * Everything a screen needs, passed to its render function.
 * @typedef {object} AppContext
 * @property {Repo} repo
 * @property {Gate} gate
 * @property {Route} route
 * @property {(path: string) => void} navigate
 * @property {boolean} debug  true when the URL contains ?debug
 * @property {(fn: () => void) => void} onChange  run fn after data changes (until the screen closes)
 */

/** @typedef {(root: HTMLElement, ctx: AppContext) => (void | (() => void) | Promise<void | (() => void)>)} RenderFn */

/** @type {Record<RouteName, RenderFn>} */
const SCREENS = {
  game: game.render,
  dashboard: dashboard.render,
  events: events.render,
  eventSetup: eventSetup.render,
  history: history.render,
  catalog: catalog.render,
  themes: themes.render,
  themeEditor: themeEditor.render,
  settings: settings.render,
  resetPin: renderResetPin,
};

async function start() {
  const root = /** @type {HTMLElement} */ (document.getElementById('app'));
  let repo;
  try {
    repo = new Repo(await openAppDb());
  } catch (err) {
    replaceChildren(root, h('div', { class: 'fatal' },
      h('h1', null, 'Storage is not available'),
      h('p', null, 'This browser would not open the app’s database. Private browsing modes sometimes block it.'),
      h('pre', null, String(err))));
    return;
  }

  const gate = new Gate(repo, () => {
    if (isAdminRoute(parseRoute(location.hash))) {
      navigate('/');
      toast('Admin locked after 5 minutes without activity');
    }
  });
  const debug = new URLSearchParams(location.search).has('debug');

  /** @type {(() => void) | null} */
  let cleanup = null;
  /** @type {EventListener[]} */
  let listeners = [];
  let token = 0;

  const show = async () => {
    const my = ++token;
    cleanup?.();
    cleanup = null;
    for (const l of listeners) repo.removeEventListener('changed', l);
    listeners = [];

    const route = parseRoute(location.hash);
    // Leaving the admin screens by any route (Back button, edited URL) locks them again.
    if (!isAdminRoute(route)) gate.lock();
    else if (!gate.isUnlocked()) {
      replaceChildren(root);
      const ok = await gate.requestAccess();
      if (my !== token) return;
      if (!ok) {
        navigate('/');
        return;
      }
    }

    /** @type {AppContext} */
    const ctx = {
      repo,
      gate,
      route,
      navigate,
      debug,
      onChange: (fn) => {
        // Several writes often happen together; re-render once, shortly after.
        /** @type {number | undefined} */
        let pending;
        /** @param {Event} e */
        const l = (e) => {
          // A new image on its own changes nothing on screen until a record uses it, and
          // re-rendering would wipe a half-filled form (e.g. a new prize with its photo).
          if (/** @type {CustomEvent} */ (e).detail === 'images') return;
          clearTimeout(pending);
          pending = window.setTimeout(() => my === token && fn(), 30);
        };
        listeners.push(l);
        repo.addEventListener('changed', l);
      },
    };
    try {
      const c = await SCREENS[route.name](root, ctx);
      if (my !== token) c?.();
      else cleanup = c || null;
    } catch (err) {
      console.error(err);
      toast(err instanceof Error ? err.message : String(err), 'error', 6000);
    }
  };

  window.addEventListener('hashchange', show);
  await show();
  registerServiceWorker();
}

/**
 * The service worker (sw.js) keeps a copy of the app's files so it also starts offline.
 * Browsers only allow service workers on https:// pages and on localhost.
 */
function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (new URLSearchParams(location.search).has('nosw')) return;
  navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('Service worker not registered:', err));
}

start();
