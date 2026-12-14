// @ts-check
/**
 * Keeps the screen from going to sleep while the game screen is open, where the
 * browser supports the Screen Wake Lock API. Browsers drop the lock when the page is
 * hidden, so it is requested again when the page becomes visible.
 * Returns a function that releases it.
 */
export function keepScreenAwake() {
  const nav = /** @type {any} */ (navigator);
  if (!nav.wakeLock?.request) return () => {};
  /** @type {any} */
  let lock = null;
  let active = true;
  const acquire = async () => {
    if (!active || document.visibilityState !== 'visible') return;
    try {
      lock = await nav.wakeLock.request('screen');
    } catch {
      /* not allowed right now (e.g. low battery, or not a secure page) */
    }
  };
  const onVisible = () => {
    if (document.visibilityState === 'visible') acquire();
  };
  document.addEventListener('visibilitychange', onVisible);
  acquire();
  return () => {
    active = false;
    document.removeEventListener('visibilitychange', onVisible);
    lock?.release?.().catch(() => {});
  };
}

/** Full-screen helpers (iPad Safari uses the webkit-prefixed names). */
export const fullscreen = {
  get supported() {
    const d = /** @type {any} */ (document);
    return !!(d.fullscreenEnabled || d.webkitFullscreenEnabled);
  },
  get active() {
    const d = /** @type {any} */ (document);
    return !!(d.fullscreenElement || d.webkitFullscreenElement);
  },
  toggle() {
    const d = /** @type {any} */ (document);
    const el = /** @type {any} */ (document.documentElement);
    if (this.active) (d.exitFullscreen ?? d.webkitExitFullscreen)?.call(d);
    else (el.requestFullscreen ?? el.webkitRequestFullscreen)?.call(el)?.catch?.(() => {});
  },
};
