// @ts-check
/**
 * Admin dashboard: the running event at a glance, quick actions, backup reminder.
 */
import { h, add } from '../ui/dom.js';
import { adminShell, card, keepScroll, returnToGame } from './shell.js';
import { undoLastSpin, adjustStockDialog, downloadBackup, lineTable, lineImageUrls, describeSpin } from './actions.js';
import { availability } from '../domain/draw.js';
import { lastValidSpin } from '../domain/reducer.js';
import { loadTheme } from '../theme/presets.js';
import { fmtDateTime } from '../ui/dom.js';

/** @typedef {import('../main.js').AppContext} AppContext */

/** @param {HTMLElement} root @param {AppContext} ctx */
export async function render(root, ctx) {
  const { repo } = ctx;

  const draw = async () => {
    const ev = await repo.getActiveEvent();
    const practice = await repo.getKV('practiceMode', false);
    const lastBackup = await repo.getKV('lastBackupAt', /** @type {number | null} */ (null));
    const events = await repo.listEvents();

    /** @type {Node[]} */
    const cards = [];
    if (ev) {
      const st = await repo.getEventState(ev.id);
      const theme = await loadTheme(repo, ev.themeId);
      const urls = await lineImageUrls(repo, st);
      const avail = availability(st);
      const last = lastValidSpin(st);
      const validSpins = st.spins.filter((s) => !s.voided).length;
      cards.push(card(h('span', null, 'Running: ', h('a', { href: `#/admin/events/${ev.id}` }, ev.name)),
        h('p', { class: 'muted' }, `Theme: ${theme.name} · ${validSpins} prizes awarded · ${st.totalRemaining} left`),
        avail === 'held' ? h('div', { class: 'alert warn' }, 'Stock remains but every remaining prize has weight 0 (held back). Players see "No prizes available right now".') : null,
        avail === 'empty' ? h('div', { class: 'alert' }, 'All prizes have been claimed. Close the event when you are done.') : null,
        last ? h('p', null, 'Last spin: ', h('strong', null, describeSpin(last)), ` · ${fmtDateTime(last.ts)}`) : null,
        lineTable(st, urls),
        h('div', { class: 'row wrap' },
          h('button', { type: 'button', class: 'secondary', disabled: !last, onclick: () => undoLastSpin(repo, ev.id) }, '↶ Undo last spin'),
          h('button', { type: 'button', class: 'secondary', onclick: () => adjustStockDialog(repo, ev.id) }, '± Adjust stock'),
          h('a', { class: 'button secondary', href: `#/admin/history/${ev.id}` }, '📜 History'),
          h('a', { class: 'button secondary', href: `#/admin/events/${ev.id}` }, '⚙ Event setup'),
        )));
    } else {
      const setupCount = events.filter((e) => e.status === 'setup').length;
      cards.push(card('No event running',
        h('p', null, 'Players currently see “Come back soon!”.'),
        h('p', null, setupCount ? `${setupCount} event(s) are in setup. Open one and press Start.` : 'Create an event, add prizes, then start it.'),
        h('a', { class: 'button primary', href: '#/admin/events' }, 'Go to events')));
    }

    const practiceToggle = h('input', { type: 'checkbox', checked: practice, class: 'switch' });
    practiceToggle.addEventListener('change', () => repo.setKV('practiceMode', practiceToggle.checked));
    cards.push(card('Practice mode',
      h('label', { class: 'toggle-row' }, practiceToggle, h('span', null, practice ? 'ON: spins award nothing, stock and history are untouched.' : 'Off')),
      h('p', { class: 'muted small' }, 'Turn on to demonstrate or test the reel. A “PRACTICE” banner shows on the game screen.')));

    const days = lastBackup ? Math.floor((Date.now() - lastBackup) / 86_400_000) : null;
    cards.push(card('Backup',
      h('p', { class: days === null || days > 14 ? 'alert warn' : '' },
        days === null ? 'No backup has been made on this device yet.' : days === 0 ? 'Last backup: today.' : `Last backup: ${days} day${days === 1 ? '' : 's'} ago.`),
      h('p', { class: 'muted small' }, 'A backup is a single file with all events, history, prizes and themes. Keep a copy somewhere safe (e.g. email it to yourself).'),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'secondary', onclick: () => downloadBackup(repo) }, '⬇ Download backup'),
        h('a', { class: 'button secondary', href: '#/admin/settings' }, 'Restore…'))));

    const content = adminShell(root, ctx, '/admin');
    add(content, 
      h('div', { class: 'page-head' }, h('h1', null, 'Dashboard'),
        h('button', { type: 'button', class: 'primary big', onclick: () => returnToGame(ctx) }, '▶ Return to game')),
      ...cards);
  };

  await draw();
  ctx.onChange(() => keepScroll(draw));
}
