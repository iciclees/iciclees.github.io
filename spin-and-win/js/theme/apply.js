// @ts-check
/**
 * Applies a theme: sets CSS custom properties ("CSS variables", e.g. --primary) that the
 * stylesheets use, and starts the theme's decoration effect.
 */
import { FONT_CHOICES } from './presets.js';
import { startDecorations } from '../game/particles.js';

/** @typedef {import('../domain/types.js').ThemeConfig} ThemeConfig */
/** @typedef {import('../data/repo.js').Repo} Repo */

/**
 * The CSS variables for a theme.
 * @param {ThemeConfig} t
 * @returns {Record<string, string>}
 */
export function themeVars(t) {
  const c = t.colors;
  return {
    '--bg': c.background,
    '--surface': c.surface,
    '--primary': c.primary,
    '--accent': c.accent,
    '--text': c.text,
    '--reel-bg': c.reelBg,
    '--reel-text': c.reelText,
    '--reel-frame': c.reelFrame,
    '--button': c.button,
    '--button-text': c.buttonText,
    '--font-display': (FONT_CHOICES[t.fonts.display] ?? FONT_CHOICES.system).stack,
    '--font-body': (FONT_CHOICES[t.fonts.body] ?? FONT_CHOICES.system).stack,
  };
}

/**
 * Applies a theme to `root` (normally the whole page; the theme editor's preview
 * passes its own box instead) and starts the decoration on `canvas`, if given.
 * Returns a function that stops the decoration.
 * @param {ThemeConfig} theme
 * @param {object} o
 * @param {Repo} o.repo
 * @param {HTMLElement} [o.root]
 * @param {HTMLCanvasElement | null} [o.canvas]
 */
export async function applyTheme(theme, { repo, root = document.documentElement, canvas = null }) {
  for (const [k, v] of Object.entries(themeVars(theme))) root.style.setProperty(k, v);
  const bgUrl = await repo.getImageUrl(theme.backgroundImageId);
  root.style.setProperty('--bg-image', bgUrl ? `url("${bgUrl}")` : 'none');
  if (root === document.documentElement) {
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme.colors.background);
  }
  return canvas ? startDecorations(canvas, theme.effect, theme.confettiColors) : () => {};
}
