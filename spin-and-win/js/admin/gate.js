// @ts-check
/**
 * The admin gate: a hidden press-and-hold in the top-left corner, then a PIN pad.
 *
 * This only keeps curious players out of the admin screens. Anyone with the device
 * and some web knowledge could read the data, so it is not real security.
 *
 * Unlocking lasts for this browser tab's session (sessionStorage survives a reload but
 * not closing the tab). It ends when the admin screens are left by any route (the
 * "Return to game" button, the Back button, an edited URL) and after 5 minutes without
 * a tap or key press.
 */
import { h, replaceChildren } from '../ui/dom.js';
import { hashPin } from '../util/hash.js';
import { randomHex } from '../util/id.js';
import { toast } from '../ui/toast.js';

/** @typedef {import('../data/repo.js').Repo} Repo */

const INACTIVITY_MS = 5 * 60 * 1000;
const SESSION_KEY = 'spinwin.adminUntil';
const HOLD_MS = 2000;

export class Gate {
  /** @param {Repo} repo @param {() => void} onAutoLock called when inactivity locks admin */
  constructor(repo, onAutoLock) {
    this.repo = repo;
    this.onAutoLock = onAutoLock;
    const touch = () => this.touch();
    document.addEventListener('pointerdown', touch, true);
    document.addEventListener('keydown', touch, true);
    // The stored deadline is the only state: once it has passed, lock and tell the app.
    setInterval(() => {
      if (sessionStorage.getItem(SESSION_KEY) !== null && !this.isUnlocked()) {
        this.lock();
        this.onAutoLock();
      }
    }, 5000);
  }

  isUnlocked() {
    return Number(sessionStorage.getItem(SESSION_KEY) ?? 0) > Date.now();
  }

  /** Records activity, pushing back the auto-lock. */
  touch() {
    if (this.isUnlocked()) sessionStorage.setItem(SESSION_KEY, String(Date.now() + INACTIVITY_MS));
  }

  unlock() {
    sessionStorage.setItem(SESSION_KEY, String(Date.now() + INACTIVITY_MS));
  }

  lock() {
    sessionStorage.removeItem(SESSION_KEY);
  }

  /** @returns {Promise<{ salt: string, hash: string } | null>} */
  getPin() {
    return this.repo.getKV('pin', null);
  }

  /** @param {string} pin */
  async setPin(pin) {
    const salt = randomHex(16);
    await this.repo.setKV('pin', { salt, hash: hashPin(salt, pin) });
  }

  /** @param {string} pin */
  async checkPin(pin) {
    const stored = await this.getPin();
    return !!stored && hashPin(stored.salt, pin) === stored.hash;
  }

  /**
   * Asks for the PIN (or, the first time, to create one). Resolves true when unlocked.
   * @returns {Promise<boolean>}
   */
  async requestAccess() {
    if (this.isUnlocked()) return true;
    if (!(await this.getPin())) {
      const pin = await createPinFlow('Create an admin PIN', 'Choose 4 to 8 digits. You will need it to open the admin screens.');
      if (!pin) return false;
      await this.setPin(pin);
      await requestPersistentStorage(this.repo);
      toast('PIN saved', 'success');
    } else {
      const pin = await pinPad({ title: 'Admin PIN', subtitle: 'Enter your PIN', check: (p) => this.checkPin(p) });
      if (!pin) return false;
    }
    this.unlock();
    return true;
  }

  /**
   * Makes `el` the hidden way in: press and hold for 2 s without moving.
   * After a short moment a ring starts filling in the corner (CSS class `holding`), so
   * whoever holds can see the press is being counted.
   * @param {HTMLElement} el
   * @param {() => void} onHold
   */
  attachHoldGesture(el, onHold) {
    /** @type {number | undefined} */
    let timer;
    /** @type {number | undefined} */
    let ringTimer;
    /** @type {number | null} the pointer being held, if any */
    let held = null;
    let sx = 0;
    let sy = 0;
    const reset = () => {
      clearTimeout(timer);
      clearTimeout(ringTimer);
      el.classList.remove('holding');
      if (held !== null && el.hasPointerCapture(held)) el.releasePointerCapture(held);
      held = null;
    };
    el.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary || e.button !== 0) return; // first finger / left mouse button only
      reset();
      held = e.pointerId;
      sx = e.clientX;
      sy = e.clientY;
      // Capture: the rest of this press is delivered here even if the pointer drifts
      // off the corner or something else appears over it.
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* the pointer is already gone */
      }
      ringTimer = window.setTimeout(() => el.classList.add('holding'), 300);
      timer = window.setTimeout(() => {
        reset();
        onHold();
      }, HOLD_MS);
    });
    el.addEventListener('pointermove', (e) => {
      if (e.pointerId === held && Math.hypot(e.clientX - sx, e.clientY - sy) > 12) reset();
    });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      el.addEventListener(ev, (e) => {
        if (/** @type {PointerEvent} */ (e).pointerId === held) reset();
      });
    }
    el.addEventListener('contextmenu', (e) => e.preventDefault()); // no long-press menu
  }
}

/**
 * Asks for a new PIN twice.
 * @param {string} title @param {string} subtitle
 * @returns {Promise<string | null>}
 */
export async function createPinFlow(title, subtitle) {
  for (;;) {
    const first = await pinPad({ title, subtitle });
    if (!first) return null;
    const second = await pinPad({ title: 'Confirm the PIN', subtitle: 'Enter the same PIN again' });
    if (!second) return null;
    if (first === second) return first;
    toast('The PINs did not match. Try again.', 'error');
  }
}

/**
 * On-screen numeric keypad. Resolves with the PIN, or null if cancelled.
 * With `check`, a wrong PIN shakes the pad and lets the user try again.
 * @param {{ title: string, subtitle?: string, check?: (pin: string) => Promise<boolean> | boolean }} o
 * @returns {Promise<string | null>}
 */
export function pinPad(o) {
  return new Promise((resolve) => {
    let pin = '';
    let busy = false;
    const dots = h('div', { class: 'pin-dots', 'aria-live': 'polite' });
    const msg = h('div', { class: 'pin-msg' }, o.subtitle ?? '');
    const pad = h('div', { class: 'pin-pad' });
    const backdrop = h('div', { class: 'pin-backdrop' },
      h('div', { class: 'pin-box', role: 'dialog', 'aria-modal': 'true', 'aria-label': o.title },
        h('div', { class: 'pin-title' }, o.title),
        msg,
        dots,
        pad,
        h('button', { type: 'button', class: 'pin-cancel', onclick: () => done(null) }, 'Cancel'),
      ),
    );
    const render = () => {
      replaceChildren(dots, Array.from({ length: Math.max(4, pin.length) }, (_, i) => h('span', { class: i < pin.length ? 'on' : '' })));
    };
    /** @param {string} d */
    const press = (d) => {
      if (busy) return;
      if (d === '⌫') pin = pin.slice(0, -1);
      else if (d === 'OK') return submit();
      else if (pin.length < 8) pin += d;
      render();
    };
    const submit = async () => {
      if (pin.length < 4) {
        msg.textContent = 'At least 4 digits';
        return;
      }
      if (o.check) {
        busy = true;
        const ok = await o.check(pin);
        busy = false;
        if (!ok) {
          pin = '';
          render();
          msg.textContent = 'Wrong PIN';
          const box = /** @type {HTMLElement} */ (backdrop.firstElementChild);
          box.classList.remove('shake');
          void box.offsetWidth; // restart the CSS animation
          box.classList.add('shake');
          return;
        }
      }
      done(pin);
    };
    /** @param {string | null} value */
    const done = (value) => {
      document.removeEventListener('keydown', onKey, true);
      backdrop.remove();
      resolve(value);
    };
    /** @param {KeyboardEvent} e */
    const onKey = (e) => {
      if (/^[0-9]$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') press('⌫');
      else if (e.key === 'Enter') press('OK');
      else if (e.key === 'Escape') done(null);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    for (const d of ['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', 'OK']) {
      pad.appendChild(h('button', { type: 'button', class: d === 'OK' ? 'key ok' : 'key', dataset: { key: d }, onclick: () => press(d) }, d));
    }
    document.addEventListener('keydown', onKey, true);
    render();
    document.body.appendChild(backdrop);
  });
}

/**
 * Asks the browser not to clear this app's data when the device runs low on space.
 * Saves the answer for the Settings screen.
 * @param {Repo} repo
 */
export async function requestPersistentStorage(repo) {
  try {
    const granted = navigator.storage?.persist ? await navigator.storage.persist() : false;
    await repo.setKV('persistRequested', { at: Date.now(), granted });
    return granted;
  } catch {
    return false;
  }
}

/**
 * The #/reset-pin page: type RESET to clear a forgotten PIN.
 * @param {HTMLElement} root
 * @param {{ repo: Repo, navigate: (path: string) => void }} ctx
 */
export function renderResetPin(root, ctx) {
  const input = h('input', { type: 'text', autocomplete: 'off', placeholder: 'RESET' });
  const form = h('form', { class: 'reset-pin card' },
    h('h1', null, 'Forgot the admin PIN?'),
    h('p', null, 'Type RESET below to clear the PIN. You will be asked to create a new one the next time you open the admin screens. Your events and history are not affected.'),
    input,
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'secondary', onclick: () => ctx.navigate('/') }, 'Back to the game'),
      h('button', { type: 'submit', class: 'danger' }, 'Clear PIN'),
    ),
  );
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (input.value.trim() !== 'RESET') {
      toast('Type RESET (in capitals) to confirm.', 'error');
      return;
    }
    await ctx.repo.setKV('pin', null);
    sessionStorage.removeItem(SESSION_KEY);
    toast('PIN cleared', 'success');
    ctx.navigate('/');
  });
  replaceChildren(root, h('div', { class: 'admin plain-page' }, form));
  return () => {};
}
