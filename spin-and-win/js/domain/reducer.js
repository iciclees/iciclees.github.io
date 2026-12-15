// @ts-check
/**
 * Works out an event's current state from its log.
 *
 * The log is the only source of truth: stock, awards, voids and status are all
 * recomputed by replaying it from the start. `deriveEventState` is a pure function
 * (no I/O, no clock, no randomness), so it is easy to test.
 *
 * `validateEntry` holds the rules ("a spin needs stock", "lines can only be removed in
 * setup", ...). The repository calls it before writing an entry; the reducer calls it
 * again while replaying and skips anything invalid, so a bad entry can never corrupt
 * the derived numbers.
 */

/** @typedef {import('./types.js').LogEntry} LogEntry */
/** @typedef {import('./types.js').LogType} LogType */
/** @typedef {import('./types.js').EventState} EventState */
/** @typedef {import('./types.js').LineState} LineState */
/** @typedef {import('./types.js').SpinState} SpinState */

/** @returns {EventState} */
export function emptyState() {
  return {
    status: 'setup',
    everStarted: false,
    lines: [],
    lineById: new Map(),
    spins: [],
    settings: {},
    totalRemaining: 0,
    totalAvailableWeight: 0,
    lastSeq: 0,
    rejected: [],
  };
}

/** @param {unknown} n */
const isNonNegInt = (n) => typeof n === 'number' && Number.isInteger(n) && n >= 0;
/** @param {unknown} n */
const isWeight = (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0;
/** @param {unknown} s */
const nonEmpty = (s) => typeof s === 'string' && s.trim().length > 0;
/** @param {unknown} s */
const isOptionalString = (s) => s === null || typeof s === 'string';

/**
 * Checks whether an entry may be appended to a log whose current state is `state`.
 * @param {EventState} state
 * @param {LogType} type
 * @param {any} p payload
 * @returns {string | null} null if allowed, otherwise a human-readable reason
 */
export function validateEntry(state, type, p) {
  const closed = state.status === 'closed';
  if (closed && type !== 'event_reopened') return 'This event is closed (read-only).';
  /** @param {string} id */
  const line = (id) => state.lineById.get(id);
  /** @param {string} id */
  const spin = (id) => state.spins.find((s) => s.spinId === id);

  switch (type) {
    case 'prize_added':
      if (!p || !nonEmpty(p.lineId)) return 'Missing line id.';
      if (state.lineById.has(p.lineId)) return 'That prize line already exists.';
      if (!nonEmpty(p.nameSnapshot)) return 'A prize needs a name.';
      if (!isNonNegInt(p.count)) return 'Count must be a whole number, 0 or more.';
      if (!isWeight(p.weight)) return 'Weight must be 0 or more.';
      return null;
    case 'prize_removed':
      if (state.status !== 'setup') return 'Prize lines can only be removed before the event starts.';
      if (!line(p?.lineId)) return 'Unknown prize line.';
      return null;
    case 'prize_edited':
      if (!line(p?.lineId)) return 'Unknown prize line.';
      if (!nonEmpty(p.name)) return 'A prize needs a name.';
      if (!isOptionalString(p.imageId) || !isOptionalString(p.emoji)) return 'Invalid picture.';
      return null;
    case 'stock_adjusted': {
      const l = line(p?.lineId);
      if (!l) return 'Unknown prize line.';
      if (typeof p.delta !== 'number' || !Number.isInteger(p.delta) || p.delta === 0) return 'Adjustment must be a whole number other than 0.';
      if (!nonEmpty(p.reason)) return 'A reason is required.';
      if (l.remaining + p.delta < 0) return `Only ${l.remaining} left, cannot remove ${-p.delta}.`;
      return null;
    }
    case 'weight_changed':
      if (!line(p?.lineId)) return 'Unknown prize line.';
      if (!isWeight(p.weight)) return 'Weight must be 0 or more.';
      return null;
    case 'event_started':
      if (state.status !== 'setup') return 'The event has already started.';
      return null;
    case 'event_closed':
      if (state.status !== 'active') return 'Only a running event can be closed.';
      return null;
    case 'event_reopened':
      if (state.status !== 'closed') return 'Only a closed event can be reopened.';
      return null;
    case 'spin': {
      if (state.status !== 'active') return 'The event is not running.';
      if (!p || !nonEmpty(p.spinId)) return 'Missing spin id.';
      if (spin(p.spinId)) return 'Duplicate spin id.';
      const l = line(p.lineId);
      if (!l) return 'Unknown prize line.';
      if (l.remaining <= 0) return `${l.name} is out of stock.`;
      if (l.weight <= 0) return `${l.name} is held back.`;
      return null;
    }
    case 'spin_voided': {
      const s = spin(p?.spinId);
      if (!s) return 'Unknown spin.';
      if (s.voided) return 'That spin is already voided.';
      if (!nonEmpty(p.reason)) return 'A reason is required.';
      return null;
    }
    case 'spin_name_edited':
      if (!spin(p?.spinId)) return 'Unknown spin.';
      if (typeof p.playerName !== 'string') return 'Missing name.';
      return null;
    case 'settings_changed':
      if (!p || !nonEmpty(p.key)) return 'Missing setting key.';
      return null;
    default:
      return `Unknown entry type "${type}".`;
  }
}

/**
 * Applies one (already validated) entry to a state, in place.
 * @param {EventState} st
 * @param {LogEntry} e
 */
function applyEntry(st, e) {
  const p = e.payload;
  switch (e.type) {
    case 'prize_added': {
      /** @type {LineState} */
      const line = {
        lineId: p.lineId,
        catalogId: p.catalogId ?? null,
        name: p.nameSnapshot,
        imageId: p.imageIdSnapshot ?? null,
        emoji: p.emojiSnapshot ?? null,
        initial: p.count,
        adjustments: 0,
        awarded: 0,
        remaining: p.count,
        weight: p.weight,
        oddsPct: 0,
        order: st.lines.length,
      };
      st.lines.push(line);
      st.lineById.set(line.lineId, line);
      break;
    }
    case 'prize_removed':
      st.lines = st.lines.filter((l) => l.lineId !== p.lineId);
      st.lineById.delete(p.lineId);
      break;
    case 'prize_edited': {
      const l = /** @type {LineState} */ (st.lineById.get(p.lineId));
      l.name = p.name.trim();
      l.imageId = p.imageId;
      l.emoji = p.emoji;
      // Spins carry a copy of the prize name only so screens don't have to look the line
      // up; the line is the source of truth. An edit is a correction, so earlier spins
      // show the corrected name too (the log itself still holds the original).
      for (const s of st.spins) if (s.lineId === p.lineId) s.prizeName = l.name;
      break;
    }
    case 'stock_adjusted': {
      const l = /** @type {LineState} */ (st.lineById.get(p.lineId));
      // Count changes before the event starts are part of the starting stock;
      // only changes after the start show as "adjustments" in the reconciliation.
      if (st.status === 'setup') l.initial += p.delta;
      else l.adjustments += p.delta;
      l.remaining += p.delta;
      break;
    }
    case 'weight_changed':
      /** @type {LineState} */ (st.lineById.get(p.lineId)).weight = p.weight;
      break;
    case 'event_started':
      st.status = 'active';
      st.everStarted = true;
      break;
    case 'event_closed':
      st.status = 'closed';
      break;
    case 'event_reopened':
      st.status = 'active';
      break;
    case 'spin': {
      const l = /** @type {LineState} */ (st.lineById.get(p.lineId));
      l.awarded += 1;
      l.remaining -= 1;
      st.spins.push({
        spinId: p.spinId,
        lineId: p.lineId,
        prizeName: l.name,
        playerName: (p.playerName ?? '').trim(),
        ts: e.ts,
        seq: e.seq,
        voided: false,
        voidReason: '',
      });
      break;
    }
    case 'spin_voided': {
      const s = /** @type {SpinState} */ (st.spins.find((x) => x.spinId === p.spinId));
      s.voided = true;
      s.voidReason = p.reason;
      const l = st.lineById.get(s.lineId);
      if (l) {
        l.awarded -= 1;
        l.remaining += 1;
      }
      break;
    }
    case 'spin_name_edited': {
      const s = /** @type {SpinState} */ (st.spins.find((x) => x.spinId === p.spinId));
      s.playerName = p.playerName.trim();
      break;
    }
    case 'settings_changed':
      st.settings[p.key] = p.value;
      break;
  }
}

/** Fills in the totals and odds after all entries are applied. @param {EventState} st */
function finish(st) {
  let totalRemaining = 0;
  let totalWeight = 0;
  for (const l of st.lines) {
    totalRemaining += l.remaining;
    totalWeight += l.remaining * l.weight;
  }
  for (const l of st.lines) {
    l.oddsPct = totalWeight > 0 ? (100 * l.remaining * l.weight) / totalWeight : 0;
  }
  st.totalRemaining = totalRemaining;
  st.totalAvailableWeight = totalWeight;
}

/**
 * Replays a log into a state. Entries are sorted by `seq` first, so the order the
 * database returns them in does not matter.
 * @param {readonly LogEntry[]} log
 * @returns {EventState}
 */
export function deriveEventState(log) {
  const st = emptyState();
  const sorted = [...log].sort((a, b) => a.seq - b.seq);
  for (const e of sorted) {
    st.lastSeq = Math.max(st.lastSeq, e.seq);
    const err = validateEntry(st, e.type, e.payload);
    if (err) {
      st.rejected.push(`#${e.seq} ${e.type}: ${err}`);
      continue;
    }
    applyEntry(st, e);
  }
  finish(st);
  return st;
}

/**
 * Normalises a player name for "has this person already won?" checks:
 * case and spaces are ignored.
 * @param {string} name
 */
export function nameKey(name) {
  return name.toLowerCase().replace(/\s+/g, '');
}

/**
 * Finds an earlier non-voided win by the same player name, if any.
 * @param {EventState} st
 * @param {string} name
 * @returns {SpinState | null}
 */
export function findPreviousWin(st, name) {
  const key = nameKey(name);
  if (!key) return null;
  for (let i = st.spins.length - 1; i >= 0; i--) {
    const s = st.spins[i];
    if (!s.voided && nameKey(s.playerName) === key) return s;
  }
  return null;
}

/**
 * The most recent spin that has not been voided (used by "Undo last spin" and the
 * "Last winner" note).
 * @param {EventState} st
 * @returns {SpinState | null}
 */
export function lastValidSpin(st) {
  for (let i = st.spins.length - 1; i >= 0; i--) {
    if (!st.spins[i].voided) return st.spins[i];
  }
  return null;
}
