// @ts-check
/**
 * Service worker: a script the browser runs in the background, separate from the page.
 * It sees every request the app makes and can answer from its own cache, which is what
 * lets the installed app start with no network.
 *
 * Strategy: NETWORK FIRST, falling back to the cache.
 *  - Online: files come from the server (so you always get the latest), and each
 *    response refreshes the cached copy.
 *  - Offline: the cached copy is used.
 *
 * RELEASES: bump CACHE_VERSION whenever you change any file, then re-upload.
 * Browsers re-install the worker when this file's bytes change.
 */

const CACHE_VERSION = 'spin-and-win-v5';

/**
 * Every app on the same origin (scheme + host + port) shares one set of caches. On a
 * GitHub Pages user site, other apps live next to this one, so only caches with this
 * prefix are ours to delete.
 */
const CACHE_PREFIX = 'spin-and-win-';

/** Files cached at install time. Anything left out still gets cached on first use. */
const APP_FILES = [
	'./',
	'./index.html',
	'./manifest.json',
	'./css/base.css',
	'./css/game.css',
	'./css/admin.css',
	'./js/main.js',
	'./js/router.js',
	'./js/domain/types.js',
	'./js/domain/reducer.js',
	'./js/domain/draw.js',
	'./js/domain/strip.js',
	'./js/domain/backup.js',
	'./js/domain/eventSettings.js',
	'./js/data/idb.js',
	'./js/data/db.js',
	'./js/data/repo.js',
	'./js/game/gameScreen.js',
	'./js/game/reel.js',
	'./js/game/resultOverlay.js',
	'./js/game/audio.js',
	'./js/game/particles.js',
	'./js/game/confetti.js',
	'./js/game/wakelock.js',
	'./js/admin/gate.js',
	'./js/admin/shell.js',
	'./js/admin/actions.js',
	'./js/admin/dashboard.js',
	'./js/admin/events.js',
	'./js/admin/eventSetup.js',
	'./js/admin/history.js',
	'./js/admin/catalog.js',
	'./js/admin/themes.js',
	'./js/admin/themeEditor.js',
	'./js/admin/settings.js',
	'./js/theme/presets.js',
	'./js/theme/apply.js',
	'./js/ui/dom.js',
	'./js/ui/modal.js',
	'./js/ui/confirm.js',
	'./js/ui/toast.js',
	'./js/ui/imagePicker.js',
	'./js/ui/stepper.js',
	'./js/util/id.js',
	'./js/util/image.js',
	'./js/util/hash.js',
	'./js/util/csv.js',
	'./js/util/download.js',
	'./js/util/random.js',
	'./js/util/offline.js',
	'./fonts/bungee.woff2',
	'./fonts/fredoka-600.woff2',
	'./fonts/berkshire-swash.woff2',
	'./fonts/creepster.woff2',
	'./fonts/pacifico.woff2',
	'./icon/icon-192.png',
	'./icon/icon-512.png',
	'./icon/icon-maskable-192.png',
	'./icon/icon-maskable-512.png',
	'./icon/apple-touch-icon.png',
	'./icon/prizes/chocolate-box.svg',
];

// Minimal types for the service-worker globals (the project's type checker is set up
// for pages, not workers).
/** @typedef {Event & { waitUntil(p: Promise<unknown>): void }} ExtendableEvent */
/** @typedef {ExtendableEvent & { request: Request, respondWith(r: Response | Promise<Response>): void }} FetchEvent */
/** @typedef {{ url: string, postMessage(message: unknown): void }} WindowClient */
/** @typedef {{ claim(): Promise<void>, matchAll(options: { includeUncontrolled: boolean, type: 'window' }): Promise<WindowClient[]> }} Clients */
/** @typedef {{ skipWaiting(): Promise<void>, clients: Clients, registration: { scope: string }, location: Location, addEventListener(type: string, fn: (e: any) => void): void }} SwScope */
const sw = /** @type {SwScope} */ (/** @type {unknown} */ (self));

/**
 * Downloads one file for the offline copy, trying once more if it fails (a dropped
 * connection shouldn't cost the whole install). The error names the file, so the app
 * can show which one failed.
 * @param {Cache} cache @param {string} url
 */
async function precacheFile(cache, url) {
	let problem = '';
	for (let attempt = 1; attempt <= 2; attempt++) {
		try {
			// cache: 'reload' skips the browser's HTTP cache so we store fresh copies.
			const response = await fetch(new Request(url, { cache: 'reload' }));
			if (response.ok) return cache.put(url, response);
			problem = `HTTP ${response.status}`;
		} catch (err) {
			problem = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
		}
	}
	throw new Error(`${url}: ${problem}`);
}

/**
 * Sends a message to every open page of this app. includeUncontrolled reaches pages
 * opened before this worker existed (e.g. the very first launch); the scope check skips
 * other apps on the same origin.
 * @param {unknown} message
 */
async function tellPages(message) {
	const pages = await sw.clients.matchAll({ includeUncontrolled: true, type: 'window' });
	for (const page of pages) if (page.url.startsWith(sw.registration.scope)) page.postMessage(message);
}

sw.addEventListener('install', (/** @type {ExtendableEvent} */ event) => {
	// All or nothing: if any file fails, the install fails and the browser tries again
	// on the next launch. A half-filled cache is deleted rather than left behind.
	event.waitUntil((async () => {
		const cache = await caches.open(CACHE_VERSION);
		try {
			await Promise.all(APP_FILES.map((url) => precacheFile(cache, url)));
		} catch (err) {
			await caches.delete(CACHE_VERSION);
			await tellPages({ type: 'sw-install-failed', error: err instanceof Error ? err.message : String(err) });
			throw err;
		}
		await sw.skipWaiting();
	})());
});

sw.addEventListener('activate', (/** @type {ExtendableEvent} */ event) => {
	event.waitUntil(
		caches.keys()
			// Delete only our own older versions, never another app's caches.
			.then((names) => Promise.all(names
				.filter((n) => n.startsWith(CACHE_PREFIX) && n !== CACHE_VERSION)
				.map((n) => caches.delete(n))))
			.then(() => sw.clients.claim()),
	);
});

sw.addEventListener('fetch', (/** @type {FetchEvent} */ event) => {
	const req = event.request;
	if (req.method !== 'GET') return;
	const url = new URL(req.url);
	if (url.origin !== sw.location.origin) return; // only our own files
	if (url.pathname.includes('/tests/')) return; // never cache the test pages

	event.respondWith(
		fetch(req)
			.then((response) => {
				if (response.ok && response.type === 'basic') {
					const copy = response.clone();
					caches.open(CACHE_VERSION).then((cache) => cache.put(req, copy));
				}
				return response;
			})
			.catch(async () => {
				const cached = await caches.match(req, { ignoreSearch: req.mode === 'navigate' });
				if (cached) return cached;
				// Offline navigation to any address in the app: serve the app shell.
				if (req.mode === 'navigate') {
					const shell = await caches.match('./index.html');
					if (shell) return shell;
				}
				return new Response('Offline and not cached', { status: 503, statusText: 'Offline' });
			}),
	);
});
