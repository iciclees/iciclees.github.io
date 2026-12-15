// @ts-check
/**
 * History / audit: the event's full log in plain language, with filters, void and
 * name-edit actions, and CSV export.
 */
import { h, add, fmtDateTime, fmtTime, replaceChildren } from '../ui/dom.js';
import { adminShell, card, keepScroll } from './shell.js';
import { voidSpin, editSpinName } from './actions.js';
import { deriveEventState } from '../domain/reducer.js';
import { NAME_MODES } from '../domain/eventSettings.js';
import { listAllThemes } from '../theme/presets.js';
import { toCsv } from '../util/csv.js';
import { downloadFile, dateStamp } from '../util/download.js';

/** @typedef {import('../main.js').AppContext} AppContext */
/** @typedef {import('../domain/types.js').LogEntry} LogEntry */
/** @typedef {import('../domain/types.js').SpinState} SpinState */

/** @typedef {{ entry: LogEntry, text: string, player: string, prize: string, change: string, reason: string, voided: boolean, spin: SpinState | null, kind: string }} Row */

const FILTERS = [
  ['all', 'Everything'],
  ['spin', 'Spins'],
  ['void', 'Voids & name edits'],
  ['stock', 'Prizes, stock & weights'],
  ['status', 'Start / close'],
  ['settings', 'Settings'],
];

/** @type {Record<string, string>} */
const KIND = {
  spin: 'spin', spin_voided: 'void', spin_name_edited: 'void',
  prize_added: 'stock', prize_removed: 'stock', prize_edited: 'stock', stock_adjusted: 'stock', weight_changed: 'stock',
  event_started: 'status', event_closed: 'status', event_reopened: 'status', settings_changed: 'settings',
};

const SETTING_LABEL = /** @type {Record<string, string>} */ ({
  name: 'Event name', themeId: 'Theme', titleOverride: 'Title', subtitleOverride: 'Subtitle',
  'settings.showRemaining': '“Prizes left” panel', 'settings.showNameField': 'Name box',
  'settings.nameMode': 'Player name',
});
const NAME_MODE_LABEL = new Map(/** @type {readonly (readonly [string, string])[]} */ (NAME_MODES));

/**
 * Turns the log into readable rows.
 * @param {LogEntry[]} log
 * @param {Map<string, string>} themeNames
 * @returns {Row[]}
 */
export function describeLog(log, themeNames = new Map()) {
  const st = deriveEventState(log);
  // Each line's latest name (an edit corrects every row that mentions the prize), and
  // separately its look as the log is walked, so an edit row can say what it changed.
  /** @type {Map<string, string>} */
  const lineName = new Map();
  for (const e of log) {
    if (e.type === 'prize_added') lineName.set(e.payload.lineId, e.payload.nameSnapshot);
    if (e.type === 'prize_edited' && lineName.has(e.payload.lineId) && typeof e.payload.name === 'string') lineName.set(e.payload.lineId, e.payload.name.trim());
  }
  /** @type {Map<string, { name: string, imageId: string | null, emoji: string | null }>} */
  const lookSoFar = new Map();
  const spinById = new Map(st.spins.map((s) => [s.spinId, s]));
  /** @param {string} id */
  const ln = (id) => lineName.get(id) ?? 'unknown prize';
  /** @param {number} n */
  const signed = (n) => (n > 0 ? `+${n}` : `−${-n}`);

  return log.map((e) => {
    const p = e.payload;
    /** @type {Row} */
    const row = { entry: e, text: '', player: '', prize: '', change: '', reason: '', voided: false, spin: null, kind: KIND[e.type] ?? 'settings' };
    switch (e.type) {
      case 'prize_added':
        lookSoFar.set(p.lineId, { name: p.nameSnapshot, imageId: p.imageIdSnapshot ?? null, emoji: p.emojiSnapshot ?? null });
        row.prize = ln(p.lineId);
        row.change = `+${p.count}`;
        row.text = `Prize added: ${p.nameSnapshot} × ${p.count}${p.weight !== 1 ? ` (weight ${p.weight})` : ''}`;
        break;
      case 'prize_edited': {
        const before = lookSoFar.get(p.lineId);
        const name = String(p.name ?? '').trim();
        const renamed = !!before && before.name !== name;
        const newPicture = !!before && (before.imageId !== p.imageId || before.emoji !== p.emoji);
        if (before) lookSoFar.set(p.lineId, { name, imageId: p.imageId, emoji: p.emoji });
        row.prize = ln(p.lineId);
        if (renamed) row.text = `Prize renamed: “${before.name}” → “${name}”${newPicture ? ', picture changed' : ''}`;
        else if (newPicture) row.text = `Picture of ${name} changed`;
        else row.text = `Prize ${name} edited (no change)`;
        break;
      }
      case 'prize_removed':
        row.prize = ln(p.lineId);
        row.text = `Prize removed: ${row.prize}`;
        break;
      case 'stock_adjusted':
        row.prize = ln(p.lineId);
        row.change = signed(p.delta);
        row.reason = p.reason;
        row.text = `Stock ${signed(p.delta)} ${row.prize} (${p.reason})`;
        break;
      case 'weight_changed':
        row.prize = ln(p.lineId);
        row.text = `Weight of ${row.prize} set to ${p.weight}${p.weight === 0 ? ' (held back)' : ''}`;
        break;
      case 'event_started': row.text = 'Event started'; break;
      case 'event_closed': row.text = 'Event closed'; break;
      case 'event_reopened': row.text = 'Event reopened'; break;
      case 'spin': {
        const s = spinById.get(p.spinId) ?? null;
        row.spin = s;
        row.prize = ln(p.lineId);
        row.player = s?.playerName ?? p.playerName ?? '';
        row.voided = !!s?.voided;
        row.change = '−1';
        row.text = row.player ? `${row.player} won ${row.prize}` : `${row.prize} won (no name)`;
        if ((p.playerName ?? '') !== row.player) row.text += ` (name originally “${p.playerName ?? ''}”)`;
        break;
      }
      case 'spin_voided': {
        const s = spinById.get(p.spinId);
        row.prize = s?.prizeName ?? '';
        row.player = s?.playerName ?? '';
        row.reason = p.reason;
        row.change = '+1';
        row.text = `Spin voided: ${s ? (s.playerName ? `${s.playerName}’s ${s.prizeName}` : s.prizeName) : 'unknown spin'} returned to stock (${p.reason})`;
        break;
      }
      case 'spin_name_edited': {
        const s = spinById.get(p.spinId);
        row.prize = s?.prizeName ?? '';
        row.player = p.playerName;
        row.text = `Name on spin #${s?.seq ?? '?'} changed to “${p.playerName}”`;
        break;
      }
      case 'settings_changed': {
        let value = p.value;
        if (p.key === 'themeId') value = themeNames.get(String(p.value)) ?? p.value;
        if (p.key === 'settings.nameMode') value = NAME_MODE_LABEL.get(String(p.value)) ?? p.value;
        if (typeof value === 'boolean') value = value ? 'on' : 'off';
        row.text = `${SETTING_LABEL[p.key] ?? p.key} set to ${value === '' ? '(default)' : `“${value}”`}`;
        break;
      }
      default:
        row.text = e.type;
    }
    return row;
  });
}

/** @param {HTMLElement} root @param {AppContext} ctx */
export async function render(root, ctx) {
  const { repo } = ctx;
  const eventId = ctx.route.params.id;
  let filter = 'all';
  let search = '';
  let newestFirst = true;

  const draw = async () => {
    const ev = await repo.getEvent(eventId);
    const content = adminShell(root, ctx, '/admin/events');
    if (!ev) {
      add(content, card('Event not found', h('a', { href: '#/admin/events' }, 'Back to events')));
      return;
    }
    const themeNames = new Map((await listAllThemes(repo)).map((t) => [t.id, t.name]));
    const log = await repo.getLog(eventId);
    const st = deriveEventState(log);
    const rows = describeLog(log, themeNames);
    const closed = st.status === 'closed';

    const tbody = h('tbody');
    const countEl = h('span', { class: 'muted' });
    const fill = () => {
      const q = search.trim().toLowerCase();
      let list = rows.filter((r) => (filter === 'all' || r.kind === filter) && (!q || r.text.toLowerCase().includes(q)));
      if (newestFirst) list = [...list].reverse();
      countEl.textContent = `${list.length} of ${rows.length} entries`;
      replaceChildren(tbody, list.map((r) => {
        const s = r.spin;
        return h('tr', { class: [r.voided && 'voided', `k-${r.kind}`] },
          h('td', { class: 'num muted' }, String(r.entry.seq)),
          h('td', { class: 'nowrap', title: fmtDateTime(r.entry.ts) }, fmtTime(r.entry.ts)),
          h('td', null, r.text, r.voided && s ? h('span', { class: 'badge warn' }, `voided: ${s.voidReason}`) : null),
          h('td', { class: 'actions' }, s && !closed
            ? [
                !s.voided ? h('button', { type: 'button', class: 'small secondary', onclick: () => voidSpin(repo, eventId, s) }, 'Void') : null,
                h('button', { type: 'button', class: 'small secondary', onclick: () => editSpinName(repo, eventId, s) }, 'Edit name'),
              ]
            : null));
      }));
    };

    const filterSel = h('select', { 'aria-label': 'filter' }, FILTERS.map(([v, l]) => h('option', { value: v, selected: v === filter }, l)));
    filterSel.addEventListener('change', () => { filter = filterSel.value; fill(); });
    const searchIn = h('input', { type: 'search', placeholder: 'Search names, prizes…', value: search });
    searchIn.addEventListener('input', () => { search = searchIn.value; fill(); });
    const order = h('input', { type: 'checkbox', checked: newestFirst });
    order.addEventListener('change', () => { newestFirst = order.checked; fill(); });

    const exportCsv = () => {
      const csv = toCsv(['Seq', 'Date', 'Time', 'Type', 'Description', 'Player', 'Prize', 'Stock change', 'Reason', 'Voided'],
        rows.map((r) => {
          const d = new Date(r.entry.ts);
          return [r.entry.seq, d.toLocaleDateString(), d.toLocaleTimeString(), r.entry.type, r.text, r.player, r.prize, r.change, r.reason, r.voided ? 'yes' : ''];
        }));
      const safe = ev.name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'event';
      downloadFile(`${safe}-history-${dateStamp()}.csv`, csv, 'text/csv;charset=utf-8');
    };

    const awarded = st.spins.filter((s) => !s.voided).length;
    const voids = st.spins.length - awarded;
    add(content, 
      h('div', { class: 'page-head' },
        h('h1', null, 'History: ', h('a', { href: `#/admin/events/${eventId}` }, ev.name)),
        h('button', { type: 'button', class: 'secondary', onclick: exportCsv }, '⬇ Export CSV')),
      h('p', { class: 'muted' }, `${awarded} prizes awarded, ${voids} voided spin${voids === 1 ? '' : 's'}, ${st.totalRemaining} left. Nothing in this list is ever deleted: voids and corrections are added as new entries.`),
      card(null,
        h('div', { class: 'row wrap align-center' }, filterSel, searchIn, h('label', { class: 'toggle-row' }, order, h('span', null, 'Newest first')), countEl),
        h('div', { class: 'table-wrap' }, h('table', { class: 'history' },
          h('thead', null, h('tr', null, h('th', { class: 'num' }, '#'), h('th', null, 'Time'), h('th', null, 'What happened'), h('th', null, ''))),
          tbody))));
    fill();
  };

  await draw();
  ctx.onChange(() => keepScroll(draw));
}
