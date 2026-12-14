// @ts-check
/**
 * The vertical slot reel: a window showing three cells, with the middle one on the
 * centre line. Spinning scrolls a long strip of cells (see domain/strip.js) and stops
 * with the winning cell on the centre line. The direction follows the indices: when
 * stopIndex < startIndex (what buildStrip produces) the strip slides downward, with
 * lower-index cells entering from the top, like a casino slot reel.
 *
 * The motion is driven by requestAnimationFrame (a callback before each screen
 * repaint) and moves the strip with a CSS translate3d transform, which the browser can
 * animate on the GPU smoothly, even on an iPad.
 */

import { h, replaceChildren } from '../ui/dom.js';

/**
 * @typedef {object} SpinOptions
 * @property {string[]} cells     line ids, top to bottom
 * @property {number} startIndex  cell on the centre line at the start
 * @property {number} stopIndex   cell on the centre line at the end (the winner);
 *   below startIndex scrolls downward, above it upward. Needs two cells beyond it
 *   in the direction of travel for the settle bounce.
 * @property {number} durationMs
 * @property {boolean} [reducedMotion] shorter, simpler motion with no bounce
 * @property {() => void} [onTick] called each time a cell crosses the centre line
 */

/** Ease-out: fast at first, slowing to a stop. @param {number} t 0..1 */
const easeOutQuart = (t) => 1 - Math.pow(1 - t, 4);
/** @param {number} t */
const easeInOutSine = (t) => -(Math.cos(Math.PI * t) - 1) / 2;
/** @param {number} t */
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

export class Reel {
  /**
   * @param {(lineId: string) => HTMLElement} renderCell draws one cell's contents
   */
  constructor(renderCell) {
    this.renderCell = renderCell;
    this.track = h('div', { class: 'reel-track' });
    this.el = h('div', { class: 'reel-window' },
      this.track,
      h('div', { class: 'reel-shade top' }),
      h('div', { class: 'reel-shade bottom' }),
      h('div', { class: 'reel-line' }),
    );
    this.cellH = 0;
    /** Position: which cell index is on the centre line (fractional while moving). */
    this.pos = 1;
    /** @type {string[]} */
    this.cells = [];
    this.spinning = false;
    this.observer = new ResizeObserver(() => this.measure());
    this.observer.observe(this.el);
  }

  measure() {
    const hgt = this.el.clientHeight / 3;
    if (hgt > 0 && hgt !== this.cellH) {
      this.cellH = hgt;
      this.el.style.setProperty('--cell-h', `${hgt}px`);
      this.place();
    }
  }

  /** Moves the strip so cell `this.pos` sits on the centre line. */
  place() {
    const y = (1 - this.pos) * this.cellH;
    this.track.style.transform = `translate3d(0, ${y.toFixed(2)}px, 0)`;
  }

  /** @param {string[]} cells */
  setCells(cells) {
    this.cells = cells;
    replaceChildren(this.track, cells.map((id) => h('div', { class: 'reel-cell' }, this.renderCell(id))));
  }

  /**
   * Shows a resting reel with `centerId` on the centre line.
   * @param {string | null} aboveId @param {string | null} centerId @param {string | null} belowId
   */
  showStatic(aboveId, centerId, belowId) {
    const cells = [aboveId, centerId, belowId].map((x) => x ?? '');
    this.setCells(cells);
    this.pos = 1;
    this.measure();
    this.place();
  }

  /** Line id currently on the centre line. */
  get centerId() {
    return this.cells[Math.round(this.pos)] ?? null;
  }

  /**
   * Spins to the stop index. Resolves when the reel has come to rest.
   * @param {SpinOptions} o
   * @returns {Promise<void>}
   */
  spin(o) {
    this.setCells(o.cells);
    this.measure();
    const reduced = !!o.reducedMotion;
    // +1: the strip slides up (pos increases); -1: it slides down (pos decreases).
    const dir = Math.sign(o.stopIndex - o.startIndex) || 1;
    const from = !reduced ? o.startIndex
      : dir > 0 ? Math.max(o.startIndex, o.stopIndex - 6) : Math.min(o.startIndex, o.stopIndex + 6);
    const to = o.stopIndex;
    const duration = reduced ? Math.min(o.durationMs, 1200) : Math.max(300, o.durationMs);
    // Past the line in the direction of travel, then settle back.
    const overshoot = reduced || duration < 800 ? 0 : 0.22 * dir;
    const mainShare = overshoot ? 0.86 : 1;
    this.pos = from;
    this.place();
    this.spinning = true;
    this.el.classList.add('spinning');
    let lastCell = Math.round(from);

    return new Promise((resolve) => {
      const t0 = performance.now();
      /** @param {number} now */
      const frame = (now) => {
        const t = Math.min(1, (now - t0) / duration);
        if (t < mainShare) {
          const u = t / mainShare;
          this.pos = from + (to + overshoot - from) * (reduced ? easeOutCubic(u) : easeOutQuart(u));
        } else {
          const u = (t - mainShare) / (1 - mainShare);
          this.pos = to + overshoot * (1 - easeInOutSine(u));
        }
        this.place();
        const cell = Math.round(this.pos);
        if (cell !== lastCell) {
          lastCell = cell;
          o.onTick?.();
        }
        if (t < 1) {
          requestAnimationFrame(frame);
        } else {
          this.pos = to;
          this.place();
          this.spinning = false;
          this.el.classList.remove('spinning');
          resolve();
        }
      };
      requestAnimationFrame(frame);
    });
  }

  destroy() {
    this.observer.disconnect();
  }
}
