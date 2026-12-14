// @ts-check
/**
 * The draw: picks which prize line the next spin wins.
 *
 * Chance of line i = remaining_i × weight_i / Σ(remaining × weight).
 * A line with weight 0 is "held back" and never drawn, however much stock it has.
 */

/** @typedef {import('./types.js').EventState} EventState */
/** @typedef {import('./types.js').LineState} LineState */
/** @typedef {import('../util/random.js').Rng} Rng */

/**
 * @typedef {'ok' | 'empty' | 'held' | 'not-active'} Availability
 * - ok: at least one prize can be won
 * - empty: no stock left at all
 * - held: stock remains, but every line with stock has weight 0
 * - not-active: the event is in setup or closed
 */

/**
 * @param {EventState} st
 * @returns {Availability}
 */
export function availability(st) {
  if (st.status !== 'active') return 'not-active';
  if (st.totalRemaining <= 0) return 'empty';
  if (st.totalAvailableWeight <= 0) return 'held';
  return 'ok';
}

/**
 * Lines that can currently be won (stock > 0 and weight > 0).
 * @param {readonly LineState[]} lines
 */
export function drawableLines(lines) {
  return lines.filter((l) => l.remaining > 0 && l.weight > 0);
}

/**
 * Weighted pick from a list of lines using remaining × weight.
 * @param {readonly LineState[]} lines
 * @param {Rng} rng
 * @returns {LineState | null} null when nothing can be drawn
 */
export function weightedPick(lines, rng) {
  const pool = drawableLines(lines);
  let total = 0;
  for (const l of pool) total += l.remaining * l.weight;
  if (total <= 0) return null;
  let r = rng() * total;
  for (const l of pool) {
    r -= l.remaining * l.weight;
    if (r < 0) return l;
  }
  return pool[pool.length - 1]; // guards against floating-point rounding at the very end
}

/**
 * Draws the winning line for the next spin.
 * @param {EventState} st
 * @param {Rng} rng
 * @returns {{ ok: true, line: LineState } | { ok: false, reason: Availability }}
 */
export function drawPrize(st, rng) {
  const a = availability(st);
  if (a !== 'ok') return { ok: false, reason: a };
  const line = weightedPick(st.lines, rng);
  if (!line) return { ok: false, reason: 'held' };
  return { ok: true, line };
}
