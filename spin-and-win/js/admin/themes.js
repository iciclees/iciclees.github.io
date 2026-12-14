// @ts-check
/**
 * Themes list: built-in presets and custom themes; duplicate, edit, import, export.
 */
import { h, add } from '../ui/dom.js';
import { adminShell, keepScroll } from './shell.js';
import { listAllThemes, PRESETS } from '../theme/presets.js';
import { themeVars } from '../theme/apply.js';
import { exportTheme, importTheme } from '../domain/backup.js';
import { downloadFile, pickFile } from '../util/download.js';
import { confirmDialog } from '../ui/confirm.js';
import { guard } from '../ui/toast.js';
import { newId } from '../util/id.js';

/** @typedef {import('../main.js').AppContext} AppContext */
/** @typedef {import('../domain/types.js').ThemeConfig} ThemeConfig */

export const DRAFT_KEY = 'spinwin.themeDraft';

/**
 * Opens the editor on an unsaved copy of `theme`.
 * @param {AppContext} ctx @param {ThemeConfig} theme @param {string} name
 */
export function editCopy(ctx, theme, name) {
  const { builtIn, ...rest } = theme;
  const draft = { ...structuredClone(rest), id: newId('th'), name };
  sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  ctx.navigate('/admin/themes/draft');
}

/** @param {HTMLElement} root @param {AppContext} ctx */
export async function render(root, ctx) {
  const { repo } = ctx;

  const draw = async () => {
    const themes = await listAllThemes(repo);
    const events = await repo.listEvents();
    const tiles = [];
    for (const t of themes) {
      const usedBy = events.filter((e) => e.themeId === t.id);
      const bg = await repo.getImageUrl(t.backgroundImageId);
      const swatch = h('div', { class: 'theme-swatch', style: { ...themeVars(t), '--bg-image': bg ? `url("${bg}")` : 'none' } },
        h('div', { class: 'sw-title' }, t.title),
        h('div', { class: 'sw-reel' }, h('span', null, '🍫 Prize')),
        h('div', { class: 'sw-btn' }, 'SPIN'),
        h('div', { class: 'sw-dots' }, t.confettiColors.slice(0, 5).map((c) => h('i', { style: { background: c } }))));
      const del = async () => {
        const msg = usedBy.length ? `It is used by ${usedBy.map((e) => e.name).join(', ')}; they will fall back to Classic.` : 'This cannot be undone.';
        const ok = await confirmDialog({ title: `Delete “${t.name}”?`, message: msg, confirmLabel: 'Delete', danger: true });
        if (ok) await guard(() => repo.deleteTheme(t.id), 'Theme deleted');
      };
      const exp = () => guard(async () => {
        const data = await exportTheme(repo, t);
        downloadFile(`theme-${t.name.replace(/[^\w-]+/g, '-').toLowerCase()}.json`, JSON.stringify(data, null, 1), 'application/json');
      });
      tiles.push(h('div', { class: 'theme-tile' },
        swatch,
        h('div', { class: 'tile-name' }, t.name, t.builtIn ? h('span', { class: 'badge' }, 'built-in') : null),
        h('div', { class: 'muted small' }, usedBy.length ? `Used by ${usedBy.length} event${usedBy.length === 1 ? '' : 's'}` : 'Not used'),
        h('div', { class: 'row wrap' },
          h('a', { class: 'button small secondary', href: `#/admin/themes/${t.id}` }, t.builtIn ? 'View' : 'Edit'),
          h('button', { type: 'button', class: 'small secondary', onclick: () => editCopy(ctx, t, `${t.name} copy`) }, 'Duplicate'),
          h('button', { type: 'button', class: 'small secondary', onclick: exp }, 'Export'),
          t.builtIn ? null : h('button', { type: 'button', class: 'small secondary', onclick: del }, 'Delete'))));
    }

    const importBtn = async () => {
      const file = await pickFile('.json,application/json');
      if (!file) return;
      const t = await guard(async () => importTheme(repo, JSON.parse(await file.text())), 'Theme imported');
      if (t) ctx.navigate(`/admin/themes/${t.id}`);
    };

    const content = adminShell(root, ctx, '/admin/themes');
    add(content, 
      h('div', { class: 'page-head' }, h('h1', null, 'Themes'),
        h('div', { class: 'row' },
          h('button', { type: 'button', class: 'secondary', onclick: importBtn }, '⬆ Import theme…'),
          h('button', { type: 'button', class: 'primary', onclick: () => editCopy(ctx, PRESETS[0], 'My theme') }, '+ New theme'))),
      h('p', { class: 'muted' }, 'Built-in themes are read-only: duplicate one to make your own version. Each event picks its theme in its setup screen.'),
      h('div', { class: 'theme-grid' }, tiles));
  };

  await draw();
  ctx.onChange(() => keepScroll(draw));
}
