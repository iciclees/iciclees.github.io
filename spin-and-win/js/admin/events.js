// @ts-check
/**
 * Events list: running, in setup and closed events; create a new one.
 */
import { h, add, fmtDateTime } from '../ui/dom.js';
import { adminShell, card, keepScroll } from './shell.js';
import { listAllThemes, DEFAULT_THEME_ID } from '../theme/presets.js';
import { guard } from '../ui/toast.js';
import { promptDialog } from '../ui/confirm.js';

/** @typedef {import('../main.js').AppContext} AppContext */
/** @typedef {import('../domain/types.js').EventRecord} EventRecord */

const STATUS_LABEL = { active: 'Running', setup: 'In setup', closed: 'Closed' };

/**
 * Asks for a name and duplicates an event's prize lines into a new setup event.
 * @param {AppContext} ctx @param {EventRecord} ev
 */
export async function duplicateEventFlow(ctx, ev) {
  const name = await promptDialog({ title: 'Duplicate event', label: 'Name for the new event', initial: `${ev.name} (copy)`, confirmLabel: 'Duplicate' });
  if (!name) return;
  const copy = await guard(() => ctx.repo.duplicateEvent(ev.id, name), 'Event duplicated');
  if (copy) ctx.navigate(`/admin/events/${copy.id}`);
}

/** @param {HTMLElement} root @param {AppContext} ctx */
export async function render(root, ctx) {
  const { repo } = ctx;

  const draw = async () => {
    const events = await repo.listEvents();
    const themes = await listAllThemes(repo);
    const themeName = new Map(themes.map((t) => [t.id, t.name]));

    const nameInput = h('input', { type: 'text', placeholder: 'e.g. Christmas 2026', maxlength: '80' });
    const themeSelect = h('select', null, themes.map((t) => h('option', { value: t.id, selected: t.id === DEFAULT_THEME_ID }, t.name)));
    // Pick a theme matching the name as the user types (Christmas → Christmas theme...).
    nameInput.addEventListener('input', () => {
      const n = nameInput.value.toLowerCase();
      const hit = themes.find((t) => n.includes(t.name.toLowerCase().replace(/'s$/, '')));
      if (hit) themeSelect.value = hit.id;
    });
    const form = h('form', { class: 'row wrap align-end' },
      h('label', { class: 'field grow' }, h('span', null, 'Event name'), nameInput),
      h('label', { class: 'field' }, h('span', null, 'Theme'), themeSelect),
      h('button', { type: 'submit', class: 'primary' }, '+ Create event'));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const ev = await guard(() => repo.createEvent({ name: nameInput.value, themeId: themeSelect.value }));
      if (ev) ctx.navigate(`/admin/events/${ev.id}`);
    });

    /** @param {'active' | 'setup' | 'closed'} status */
    const section = async (status) => {
      const list = events.filter((e) => e.status === status);
      if (!list.length) return null;
      const rows = [];
      for (const ev of list) {
        const st = await repo.getEventState(ev.id);
        const awarded = st.spins.filter((s) => !s.voided).length;
        rows.push(h('tr', null,
          h('td', null, h('a', { href: `#/admin/events/${ev.id}`, class: 'strong' }, ev.name)),
          h('td', null, themeName.get(ev.themeId) ?? 'Classic'),
          h('td', { class: 'num' }, `${st.lines.length}`),
          h('td', { class: 'num' }, `${awarded} / ${awarded + st.totalRemaining}`),
          h('td', { class: 'muted' }, fmtDateTime(ev.createdAt)),
          h('td', { class: 'actions' },
            h('a', { class: 'button small secondary', href: `#/admin/events/${ev.id}` }, 'Open'),
            h('a', { class: 'button small secondary', href: `#/admin/history/${ev.id}` }, 'History'),
            h('button', { type: 'button', class: 'small secondary', onclick: () => duplicateEventFlow(ctx, ev) }, 'Duplicate'))));
      }
      return card(`${STATUS_LABEL[status]} (${list.length})`, h('div', { class: 'table-wrap' }, h('table', null,
        h('thead', null, h('tr', null, h('th', null, 'Event'), h('th', null, 'Theme'), h('th', { class: 'num' }, 'Prize lines'), h('th', { class: 'num' }, 'Awarded'), h('th', null, 'Created'), h('th', null, ''))),
        h('tbody', null, rows))));
    };

    const sections = [await section('active'), await section('setup'), await section('closed')];
    const content = adminShell(root, ctx, '/admin/events');
    add(content, 
      h('div', { class: 'page-head' }, h('h1', null, 'Events')),
      card('New event', form, h('p', { class: 'muted small' }, 'You will add prizes on the next screen. Only one event can run at a time.')),
      ...sections.filter((s) => s !== null),
      events.length ? null : h('p', { class: 'muted' }, 'No events yet.'));
  };

  await draw();
  ctx.onChange(() => keepScroll(draw));
}
