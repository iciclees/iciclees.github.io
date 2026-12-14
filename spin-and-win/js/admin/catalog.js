// @ts-check
/**
 * Catalog: reusable prize definitions (name + picture or emoji). Events copy from here,
 * so editing a catalog item later doesn't change the history of past events.
 */
import { h, add, prizeVisual } from '../ui/dom.js';
import { adminShell, card, keepScroll } from './shell.js';
import { openModal } from '../ui/modal.js';
import { imagePicker } from '../ui/imagePicker.js';
import { guard } from '../ui/toast.js';

/** @typedef {import('../main.js').AppContext} AppContext */
/** @typedef {import('../domain/types.js').CatalogItem} CatalogItem */
/** @typedef {import('../data/repo.js').Repo} Repo */

/**
 * Add/edit dialog.
 * @param {Repo} repo @param {CatalogItem | null} item null = new
 */
export function editCatalogItem(repo, item) {
  const name = h('input', { type: 'text', value: item?.name ?? '', placeholder: 'e.g. Lindt chocolate bar', maxlength: '60' });
  const picker = imagePicker(repo, { imageId: item?.imageId, emoji: item?.emoji });
  const error = h('div', { class: 'form-error' });
  openModal({
    title: item ? 'Edit prize' : 'New prize',
    body: h('div', { class: 'form' },
      h('label', { class: 'field' }, h('span', null, 'Name'), name),
      h('div', { class: 'field' }, h('span', null, 'Picture'), picker.el),
      item ? h('p', { class: 'muted small' }, 'Events that already use this prize keep the name and picture they had when it was added.') : null,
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
          const saved = await guard(() => repo.saveCatalogItem({ ...(item ?? {}), name: name.value, imageId: v.imageId, emoji: v.emoji }), 'Saved');
          return !!saved;
        },
      },
    ],
  });
}

/** @param {HTMLElement} root @param {AppContext} ctx */
export async function render(root, ctx) {
  const { repo } = ctx;
  let showArchived = false;

  const draw = async () => {
    const items = await repo.listCatalog();
    const visible = items.filter((i) => showArchived || !i.archived);
    const tiles = [];
    for (const it of visible) {
      const url = await repo.getImageUrl(it.imageId);
      tiles.push(h('div', { class: ['catalog-tile', it.archived && 'archived'] },
        prizeVisual(url, it.emoji, 'tile-visual'),
        h('div', { class: 'tile-name' }, it.name, it.archived ? h('span', { class: 'badge' }, 'archived') : null),
        h('div', { class: 'row' },
          h('button', { type: 'button', class: 'small secondary', onclick: () => editCatalogItem(repo, it) }, 'Edit'),
          h('button', { type: 'button', class: 'small secondary', onclick: () => guard(() => repo.saveCatalogItem({ ...it, archived: !it.archived })) }, it.archived ? 'Restore' : 'Archive'))));
    }
    const toggle = h('input', { type: 'checkbox', checked: showArchived });
    toggle.addEventListener('change', () => {
      showArchived = toggle.checked;
      draw();
    });
    const archivedCount = items.filter((i) => i.archived).length;
    const content = adminShell(root, ctx, '/admin/catalog');
    add(content, 
      h('div', { class: 'page-head' }, h('h1', null, 'Prize catalog'),
        h('button', { type: 'button', class: 'primary', onclick: () => editCatalogItem(repo, null) }, '+ New prize')),
      h('p', { class: 'muted' }, 'Prizes you can reuse across events. Archive ones you no longer buy; they stay in past events’ history.'),
      archivedCount ? h('label', { class: 'toggle-row' }, toggle, h('span', null, `Show archived (${archivedCount})`)) : null,
      visible.length ? h('div', { class: 'catalog-grid' }, tiles) : card(null, h('p', { class: 'muted' }, 'No prizes yet. Add your first one with “+ New prize”.')));
  };

  await draw();
  ctx.onChange(() => keepScroll(draw));
}
