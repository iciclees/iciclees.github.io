// @ts-check
/**
 * One event: details, prize lines, start / close / reopen.
 */
import { h, add } from '../ui/dom.js';
import { adminShell, card, keepScroll } from './shell.js';
import { adjustStockDialog, editLineDialog, lineTable, lineImageUrls } from './actions.js';
import { duplicateEventFlow } from './events.js';
import { listAllThemes } from '../theme/presets.js';
import { stepper } from '../ui/stepper.js';
import { imagePicker } from '../ui/imagePicker.js';
import { confirmDialog } from '../ui/confirm.js';
import { guard, toast } from '../ui/toast.js';
import { newId } from '../util/id.js';
import { NAME_MODES, nameModeOf } from '../domain/eventSettings.js';

/** @typedef {import('../main.js').AppContext} AppContext */
/** @typedef {import('../domain/types.js').NameMode} NameMode */
/** @typedef {import('../domain/types.js').LineState} LineState */

/** @param {HTMLElement} root @param {AppContext} ctx */
export async function render(root, ctx) {
  const { repo } = ctx;
  const eventId = ctx.route.params.id;

  const draw = async () => {
    const ev = await repo.getEvent(eventId);
    const content = adminShell(root, ctx, '/admin/events');
    if (!ev) {
      add(content, card('Event not found', h('a', { href: '#/admin/events' }, 'Back to events')));
      return;
    }
    const st = await repo.getEventState(eventId);
    const urls = await lineImageUrls(repo, st);
    const themes = await listAllThemes(repo);
    const allCatalog = await repo.listCatalog();
    const catalog = allCatalog.filter((c) => !c.archived);
    const settings = await repo.getSettings();
    const closed = st.status === 'closed';
    const setup = st.status === 'setup';

    // ---- status actions
    const start = async () => {
      const ok = await confirmDialog({ title: `Start “${ev.name}”?`, message: 'Players will be able to spin straight away. Prize lines can no longer be removed (stock can still be adjusted).', confirmLabel: 'Start event' });
      if (ok) await guard(() => repo.append(eventId, 'event_started', {}), 'Event started');
    };
    const close = async () => {
      const ok = await confirmDialog({ title: `Close “${ev.name}”?`, message: 'Players will see “Come back soon!”. A closed event is read-only, but you can reopen it.', confirmLabel: 'Close event', danger: true });
      if (ok) await guard(() => repo.append(eventId, 'event_closed', {}), 'Event closed');
    };
    const reopen = () => guard(() => repo.append(eventId, 'event_reopened', {}), 'Event reopened');
    const del = async () => {
      const ok = await confirmDialog({ title: 'Delete this draft?', message: 'It has never been started, so there is no history to keep.', confirmLabel: 'Delete', danger: true });
      if (!ok) return;
      await guard(() => repo.deleteDraftEvent(eventId), 'Draft deleted');
      ctx.navigate('/admin/events');
    };

    const badge = h('span', { class: `badge status-${st.status}` }, { setup: 'In setup', active: 'Running', closed: 'Closed' }[st.status]);
    const head = h('div', { class: 'page-head' },
      h('h1', null, ev.name, ' ', badge),
      h('div', { class: 'row wrap' },
        setup ? h('button', { type: 'button', class: 'primary', onclick: start, disabled: st.totalRemaining <= 0 }, '▶ Start event') : null,
        st.status === 'active' ? h('button', { type: 'button', class: 'danger', onclick: close }, '■ Close event') : null,
        closed ? h('button', { type: 'button', class: 'secondary', onclick: reopen }, 'Reopen') : null,
        h('a', { class: 'button secondary', href: `#/admin/history/${eventId}` }, '📜 History'),
        h('button', { type: 'button', class: 'secondary', onclick: () => duplicateEventFlow(ctx, ev) }, 'Duplicate'),
        setup && !st.everStarted ? h('button', { type: 'button', class: 'secondary', onclick: del }, 'Delete draft') : null));

    // ---- details
    const name = h('input', { type: 'text', value: ev.name, maxlength: '80', disabled: closed });
    const theme = h('select', { disabled: closed }, themes.map((t) => h('option', { value: t.id, selected: t.id === ev.themeId }, t.name)));
    const title = h('input', { type: 'text', value: ev.titleOverride ?? '', placeholder: '(use the theme’s title)', maxlength: '80', disabled: closed });
    const subtitle = h('input', { type: 'text', value: ev.subtitleOverride ?? '', placeholder: '(use the theme’s subtitle)', maxlength: '120', disabled: closed });
    const showRemaining = h('input', { type: 'checkbox', checked: ev.settings.showRemaining ?? settings.showRemaining, disabled: closed });
    const currentNameMode = nameModeOf(ev.settings);
    const nameMode = h('select', { disabled: closed },
      NAME_MODES.map(([value, label]) => h('option', { value, selected: value === currentNameMode }, label)));
    const details = h('form', { class: 'form grid-2' },
      h('label', { class: 'field' }, h('span', null, 'Event name'), name),
      h('label', { class: 'field' }, h('span', null, 'Theme'), theme),
      h('label', { class: 'field' }, h('span', null, 'Title on the game screen'), title),
      h('label', { class: 'field' }, h('span', null, 'Subtitle'), subtitle),
      h('label', { class: 'field' }, h('span', null, 'Player name'), nameMode),
      h('label', { class: 'toggle-row' }, showRemaining, h('span', null, 'Show the “prizes left” panel to players')),
      closed ? null : h('div', { class: 'row' }, h('button', { type: 'submit', class: 'primary' }, 'Save details')));
    details.addEventListener('submit', (e) => {
      e.preventDefault();
      guard(() => repo.updateEvent(eventId, {
        name: name.value.trim() || ev.name,
        themeId: theme.value,
        titleOverride: title.value.trim(),
        subtitleOverride: subtitle.value.trim(),
        settings: { showRemaining: showRemaining.checked, nameMode: /** @type {NameMode} */ (nameMode.value) },
      }), 'Saved');
    });

    // ---- prize lines
    /** @param {LineState} l */
    const weightCell = (l) => {
      if (closed) return h('span', null, String(l.weight));
      const input = h('input', { type: 'number', class: 'weight-input', min: '0', step: 'any', value: String(l.weight), 'aria-label': `weight for ${l.name}` });
      input.addEventListener('change', () => {
        const w = Number(input.value);
        if (!Number.isFinite(w) || w < 0) {
          toast('Weight must be 0 or more', 'error');
          input.value = String(l.weight);
          return;
        }
        if (w !== l.weight) guard(() => repo.append(eventId, 'weight_changed', { lineId: l.lineId, weight: w }));
      });
      return h('span', { class: 'weight-wrap' }, input, l.weight === 0 ? h('span', { class: 'badge warn' }, 'held') : null);
    };
    /** In setup, the count can be edited directly (recorded as a stock adjustment). @param {LineState} l */
    const countCell = (l) => {
      if (!setup) return h('span', null, String(l.initial));
      const s = stepper({ value: l.initial, min: 0, label: `count for ${l.name}`, onChange: (v) => {
        const delta = v - l.initial;
        if (delta !== 0) guard(() => repo.append(eventId, 'stock_adjusted', { lineId: l.lineId, delta, reason: 'Count changed during setup' }));
      } });
      return s.el;
    };
    /** @param {LineState} l */
    const extra = (l) => {
      if (closed) return null;
      const edit = h('button', { type: 'button', class: 'small secondary', onclick: () =>
        editLineDialog(repo, eventId, l, l.catalogId ? allCatalog.find((c) => c.id === l.catalogId) : undefined, !setup) }, 'Edit');
      if (setup) {
        return [edit, h('button', { type: 'button', class: 'small secondary', onclick: async () => {
          const ok = await confirmDialog({ title: `Remove ${l.name}?`, confirmLabel: 'Remove', danger: true });
          if (ok) guard(() => repo.append(eventId, 'prize_removed', { lineId: l.lineId }));
        } }, 'Remove')];
      }
      return [edit, h('button', { type: 'button', class: 'small secondary', onclick: () => adjustStockDialog(repo, eventId, l.lineId) }, '± Adjust')];
    };

    const linesCard = card('Prizes',
      st.lines.length ? lineTable(st, urls, { weightCell, countCell: setup ? countCell : undefined, extra }) : h('p', { class: 'muted' }, 'No prizes yet. Add some below.'),
      h('p', { class: 'muted small' }, 'Odds: each prize’s chance is its remaining count × weight, shared out over all prizes. Weight 1 is normal, 2 is twice as likely per item, 0 holds a prize back.'));

    // ---- add a line
    const addCard = closed ? null : addLineForm();

    function addLineForm() {
      const NEW = '__new__';
      const pick = h('select', null,
        h('option', { value: '' }, '— choose a prize —'),
        catalog.map((c) => h('option', { value: c.id }, `${c.emoji ?? ''} ${c.name}`.trim())),
        h('option', { value: NEW }, '+ New prize…'));
      const newName = h('input', { type: 'text', placeholder: 'Prize name', maxlength: '60' });
      const picker = imagePicker(repo, {});
      const newBox = h('div', { class: 'new-prize', hidden: true },
        h('label', { class: 'field' }, h('span', null, 'Name'), newName),
        h('div', { class: 'field' }, h('span', null, 'Picture'), picker.el),
        h('p', { class: 'muted small' }, 'It is also saved to the catalog for next time.'));
      pick.addEventListener('change', () => {
        newBox.hidden = pick.value !== NEW;
        if (!newBox.hidden) newName.focus();
      });
      const count = stepper({ value: 10, min: 0, label: 'count' });
      const weight = stepper({ value: 1, min: 0, decimals: true, label: 'weight' });
      const form = h('form', { class: 'form' },
        h('div', { class: 'row wrap align-end' },
          h('label', { class: 'field grow' }, h('span', null, 'Prize'), pick),
          h('div', { class: 'field' }, h('span', null, 'Count'), count.el),
          h('div', { class: 'field' }, h('span', null, 'Weight'), weight.el),
          h('button', { type: 'submit', class: 'primary' }, '+ Add')),
        newBox);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        await guard(async () => {
          let item = catalog.find((c) => c.id === pick.value);
          if (pick.value === NEW) {
            const v = await picker.value();
            item = await repo.saveCatalogItem({ name: newName.value, imageId: v.imageId, emoji: v.emoji });
          }
          if (!item) throw new Error('Choose a prize first.');
          await repo.append(eventId, 'prize_added', {
            lineId: newId('ln'),
            catalogId: item.id,
            nameSnapshot: item.name,
            imageIdSnapshot: item.imageId,
            emojiSnapshot: item.emoji,
            count: count.value,
            weight: weight.value,
          });
        }, 'Prize added');
      });
      return card(setup ? 'Add a prize' : 'Add a prize (during the event)', form,
        catalog.length ? null : h('p', { class: 'muted small' }, 'Tip: the catalog keeps prizes for reuse. Choose “+ New prize…” to create one here.'));
    }

    add(content, head,
      closed ? h('div', { class: 'alert' }, 'This event is closed and read-only. Reopen it to make changes.') : null,
      linesCard, addCard, card('Details', details));
  };

  await draw();
  ctx.onChange(() => keepScroll(draw));
}
