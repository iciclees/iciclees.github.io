// @ts-check
/**
 * Builds the strip of cells the reel scrolls through.
 *
 * The run goes from near the bottom of the strip to near the top, so on screen the
 * cells move downward, as on a casino slot reel: new cells enter from the top.
 *
 * The winner has already been drawn and saved; the strip is just for show. Filler
 * cells are picked with the same remaining × weight odds as the real draw, so what
 * players see roughly matches their chances. Lines with no stock or weight 0 never
 * appear.
 */

import { drawableLines, weightedPick } from './draw.js';

/** @typedef {import('./types.js').EventState} EventState */
/** @typedef {import('./types.js').LineState} LineState */
/** @typedef {import('../util/random.js').Rng} Rng */

/**
 * @typedef {object} Strip
 * @property {string[]} cells   line ids, top to bottom
 * @property {number} stopIndex the reel stops with this cell on the centre line
 * @property {number} startIndex the cell on the centre line before the spin starts
 */

/**
 * @param {EventState} st         state BEFORE the spin was recorded
 * @param {string} winnerLineId
 * @param {Rng} rng
 * @param {{ startLineId?: string | null, minLength?: number, maxLength?: number }} [opts]
 *   startLineId: what the reel currently shows, so the new spin starts from it
 * @returns {Strip}
 */
export function buildStrip(st, winnerLineId, rng, opts = {}) {
  const minLength = opts.minLength ?? 44;
  const maxLength = opts.maxLength ?? 56;
  const pool = drawableLines(st.lines);
  const others = pool.filter((l) => l.lineId !== winnerLineId);

  const length = minLength + Math.floor(rng() * (maxLength - minLength + 1));
  const stopIndex = 2; // leaves two cells above the winner for the settle bounce
  const startIndex = length - 2; // one cell below, so the window shows three full cells

  /** @param {readonly LineState[]} from @param {string | null} avoid */
  const pick = (from, avoid) => {
    if (from.length === 0) return winnerLineId;
    let chosen = weightedPick(from, rng);
    // Avoid two identical cells in a row when there is a choice (looks more like a reel).
    for (let tries = 0; tries < 4 && chosen && chosen.lineId === avoid && from.length > 1; tries++) {
      chosen = weightedPick(from, rng);
    }
    return chosen ? chosen.lineId : winnerLineId;
  };

  /** @type {string[]} */
  const cells = [];
  for (let i = 0; i < length; i++) {
    const prev = i > 0 ? cells[i - 1] : null;
    if (i === startIndex && opts.startLineId && pool.some((l) => l.lineId === opts.startLineId)) {
      cells.push(opts.startLineId);
    } else if (i === stopIndex) {
      cells.push(winnerLineId);
    } else if (i === stopIndex - 1 || i === stopIndex + 1) {
      // Neighbours of the winner: a different prize when there is one, so the result is clear.
      cells.push(pick(others.length ? others : pool, prev));
    } else {
      cells.push(pick(pool, prev));
    }
  }
  return { cells, stopIndex, startIndex };
}
