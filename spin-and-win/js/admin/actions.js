// @ts-check
/**
 * Admin actions used from more than one screen.
 */
import { h, prizeVisual, fmtDateTime } from '../ui/dom.js';
import { openModal } from '../ui/modal.js';
import { confirmDialog, promptDialog, alertDialog } from '../ui/confirm.js';
import { stepper } from '../ui/stepper.js';
import { imagePicker } from '../ui/imagePicker.js';
import { guard, toast } from '../ui/toast.js';
import { lastValidSpin } from '../domain/reducer.js';
import { exportBackup } from '../domain/backup.js';
import { downloadFile, dateStamp } from '../util/download.js';

/** @typedef {import('../data/repo.js').Repo} Repo */
/** @typedef {import('../domain/types.js').EventState} EventState */
/** @typedef {import('../domain/types.js').SpinState} SpinState */
/** @typedef {import('../domain/types.js').LineState} LineState */
/** @typedef {import('../domain/types.js').CatalogItem} CatalogItem */

/** @param {SpinState} s */
export const describeSpin = (s) => (s.playerName ? `${s.playerName} won ${s.prizeName}` : `${s.prizeName} won (no name given)`);

/**
 * "Undo last spin": voids the most recent valid spin, putting the prize back.
 * @param {Repo} repo @param {string} eventId
 */
export async function undoLastSpin(repo, eventId) {
  const st = await repo.getEventState(eventId);
  const last = lastValidSpin(st);
  if (!last) {
    await alertDialog('Nothing to undo', 'There are no spins to undo in this event.');
    return;
  }
  const r = await confirmDialog({
    title: 'Undo last spin?',
    message: h('div', null, h('p', null, h('strong', null, describeSpin(last)), ` at ${fmtDateTime(last.ts)}.`), h('p', null, 'The prize goes back into stock. The spin stays in the history, marked as voided.')),
    confirmLabel: 'Undo spin',
    danger: true,
    reason: { label: 'Reason', initial: 'Undo last spin' },
  });
  if (!r) return;
  await guard(() => repo.append(eventId, 'spin_voided', { spinId: last.spinId, reason: r.reason }), 'Spin undone; prize returned to stock');
}

/**
 * Voids any spin from the history.
 * @param {Repo} repo @param {string} eventId @param {SpinState} spin
 */
export async function voidSpin(repo, eventId, spin) {
  const r = await confirmDialog({
    title: 'Void this spin?',
    message: h('p', null, h('strong', null, describeSpin(spin)), ` at ${fmtDateTime(spin.ts)}. The prize goes back into stock.`),
    confirmLabel: 'Void spin',
    danger: true,
    reason: { label: 'Reason (required)', placeholder: 'e.g. pressed by mistake' },
  });
  if (!r) return;
  await guard(() => repo.append(eventId, 'spin_voided', { spinId: spin.spinId, reason: r.reason }), 'Spin voided');
}

/**
 * Fixes a typo in a winner's name.
 * @param {Repo} repo @param {string} eventId @param {SpinState} spin
 */
export async function editSpinName(repo, eventId, spin) {
  const name = await promptDialog({ title: 'Edit player name', label: `Name for: ${spin.prizeName}`, initial: spin.playerName, allowEmpty: true });
  if (name === null || name.trim() === spin.playerName) return;
  await guard(() => repo.append(eventId, 'spin_name_edited', { spinId: spin.spinId, playerName: name.trim() }), 'Name updated');
}

/**
 * Adds or removes stock with a reason (e.g. "2 bars found melted").
 * @param {Repo} repo @param {string} eventId @param {string} [lineId] preselected line
 */
export async function adjustStockDialog(repo, eventId, lineId) {
  const st = await repo.getEventState(eventId);
  if (!st.lines.length) {
    await alertDialog('No prizes', 'This event has no prize lines yet.');
    return;
  }
  const select = h('select', null, st.lines.map((l) => h('option', { value: l.lineId, selected: l.lineId === lineId }, `${l.name} (${l.remaining} left)`)));
  const delta = stepper({ value: -1, step: 1, label: 'change' });
  const reason = h('input', { type: 'text', placeholder: 'e.g. 2 bars found melted', maxlength: '200' });
  const preview = h('div', { class: 'muted' });
  const error = h('div', { class: 'form-error' });
  const update = () => {
    const l = st.lineById.get(select.value);
    if (l) preview.textContent = `${l.remaining} left → ${l.remaining + delta.value} left`;
  };
  select.addEventListener('change', update);
  delta.input.addEventListener('input', update);
  delta.el.addEventListener('click', update);
  update();
  openModal({
    title: 'Adjust stock',
    body: h('div', { class: 'form' },
      h('label', { class: 'field' }, h('span', null, 'Prize'), select),
      h('label', { class: 'field' }, h('span', null, 'Change (negative removes, positive adds)'), delta.el),
      preview,
      h('label', { class: 'field' }, h('span', null, 'Reason (required)'), reason),
      error),
    actions: [
      { label: 'Cancel' },
      {
        label: 'Save adjustment',
        kind: 'primary',
        onClick: async () => {
          if (delta.value === 0) {
            error.textContent = 'The change cannot be 0.';
            return false;
          }
          if (!reason.value.trim()) {
            error.textContent = 'Please give a reason.';
            return false;
          }
          try {
            await repo.append(eventId, 'stock_adjusted', { lineId: select.value, delta: delta.value, reason: reason.value.trim() });
            toast('Stock adjusted', 'success');
            return true;
          } catch (err) {
            error.textContent = err instanceof Error ? err.message : String(err);
            return false;
          }
        },
      },
    ],
  });
}

/**
 * Corrects a prize line's name and picture (e.g. a typo made while setting up).
 * @param {Repo} repo @param {string} eventId @param {LineState} line
 * @param {CatalogItem | undefined} catalogItem the item the line was copied from, if it still exists
 * @param {boolean} started the event has started, so spins may already show this prize
 */
export function editLineDialog(repo, eventId, line, catalogItem, started) {
  const name = h('input', { type: 'text', value: line.name, maxlength: '60' });
  const picker = imagePicker(repo, { imageId: line.imageId, emoji: line.emoji });
  const syncCatalog = h('input', { type: 'checkbox', checked: true });
  const error = h('div', { class: 'form-error' });
  openModal({
    title: 'Edit prize',
    body: h('div', { class: 'form' },
      h('label', { class: 'field' }, h('span', null, 'Name'), name),
      h('div', { class: 'field' }, h('span', null, 'Picture'), picker.el),
      catalogItem ? h('label', { class: 'toggle-row' }, syncCatalog, h('span', null, `Also update “${catalogItem.name}” in the catalog`)) : null,
      started ? h('p', { class: 'muted small' }, 'Spins already awarded will show the new name.') : null,
      error),
    actions: [
      { label: 'Cancel' },
      {
        label: 'Save',
        kind: 'primary',
        onClick: async () => {
          if (!name.value.trim()) {
            error.textContent = 'Please enter a name.';
            return false;
          }
          const v = await picker.value();
          try {
            await repo.editPrizeLine(eventId, line.lineId, { name: name.value, imageId: v.imageId, emoji: v.emoji }, { updateCatalog: !!catalogItem && syncCatalog.checked });
            toast('Prize updated', 'success');
            return true;
          } catch (err) {
            error.textContent = err instanceof Error ? err.message : String(err);
            return false;
          }
        },
      },
    ],
  });
}

/** Downloads a full backup file and records when it was made. @param {Repo} repo */
export async function downloadBackup(repo) {
  await guard(async () => {
    const data = await exportBackup(repo);
    downloadFile(`spin-and-win-backup-${dateStamp()}.json`, JSON.stringify(data), 'application/json');
    await repo.setKV('lastBackupAt', Date.now());
  }, 'Backup downloaded');
}

/**
 * Loads the image URLs for a state's prize lines.
 * @param {Repo} repo @param {EventState} st
 * @returns {Promise<Map<string, string | null>>} lineId -> URL
 */
export async function lineImageUrls(repo, st) {
  /** @type {Map<string, string | null>} */
  const m = new Map();
  for (const l of st.lines) m.set(l.lineId, await repo.getImageUrl(l.imageId));
  return m;
}

/** @param {number} n */
const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');

/**
 * The reconciliation table: initial / adjusted / awarded / remaining / weight / odds,
 * with totals. `extra` adds a cell of controls per line.
 * @param {EventState} st
 * @param {Map<string, string | null>} urls
 * @param {{ weightCell?: (l: LineState) => Node, countCell?: (l: LineState) => Node, extra?: (l: LineState) => import('../ui/dom.js').Child }} [opts]
 */
export function lineTable(st, urls, opts = {}) {
  const tot = st.lines.reduce((a, l) => ({ initial: a.initial + l.initial, adj: a.adj + l.adjustments, awarded: a.awarded + l.awarded, remaining: a.remaining + l.remaining }), { initial: 0, adj: 0, awarded: 0, remaining: 0 });
  return h('div', { class: 'table-wrap' }, h('table', { class: 'lines' },
    h('thead', null, h('tr', null,
      h('th', null, 'Prize'), h('th', { class: 'num' }, 'Initial'), h('th', { class: 'num' }, 'Adjusted'), h('th', { class: 'num' }, 'Awarded'),
      h('th', { class: 'num' }, 'Remaining'), h('th', { class: 'num' }, 'Weight'), h('th', { class: 'num' }, 'Odds'), opts.extra ? h('th', null, '') : null)),
    h('tbody', null, st.lines.map((l) => h('tr', { class: l.remaining === 0 ? 'dim' : '' },
      h('td', null, h('div', { class: 'prize-cell' }, prizeVisual(urls.get(l.lineId) ?? null, l.emoji, 'mini-visual'), l.name)),
      h('td', { class: 'num' }, opts.countCell ? opts.countCell(l) : String(l.initial)),
      h('td', { class: 'num' }, signed(l.adjustments)),
      h('td', { class: 'num' }, String(l.awarded)),
      h('td', { class: 'num strong' }, String(l.remaining)),
      h('td', { class: 'num' }, opts.weightCell ? opts.weightCell(l) : l.weight === 0 ? h('span', { class: 'badge warn' }, 'held') : String(l.weight)),
      h('td', { class: 'num' }, `${l.oddsPct.toFixed(1)}%`),
      opts.extra ? h('td', { class: 'actions' }, opts.extra(l)) : null))),
    h('tfoot', null, h('tr', null,
      h('td', null, 'Total'), h('td', { class: 'num' }, String(tot.initial)), h('td', { class: 'num' }, signed(tot.adj)),
      h('td', { class: 'num' }, String(tot.awarded)), h('td', { class: 'num strong' }, String(tot.remaining)),
      h('td', null), h('td', null), opts.extra ? h('td', null) : null)),
  ),
  h('p', { class: 'muted small' }, `Check: initial + adjusted − awarded = remaining → ${tot.initial} ${tot.adj < 0 ? '−' : '+'} ${Math.abs(tot.adj)} − ${tot.awarded} = ${tot.initial + tot.adj - tot.awarded}`));
}
