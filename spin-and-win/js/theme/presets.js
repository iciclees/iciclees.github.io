// @ts-check
/**
 * Built-in theme presets (read-only; duplicate one to customise it) and the font list.
 */

/** @typedef {import('../domain/types.js').ThemeConfig} ThemeConfig */
/** @typedef {import('../domain/types.js').EffectName} EffectName */
/** @typedef {import('../domain/types.js').SoundPreset} SoundPreset */
/** @typedef {import('../data/repo.js').Repo} Repo */

/**
 * Fonts themes can choose from. The first five are system fonts (nothing to download);
 * the rest are bundled in fonts/ (see the @font-face rules in css/base.css).
 * @type {Record<string, { label: string, stack: string }>}
 */
export const FONT_CHOICES = {
  system: { label: 'System sans-serif', stack: 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif' },
  rounded: { label: 'System rounded', stack: 'ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", "Segoe UI", system-ui, sans-serif' },
  serif: { label: 'Serif', stack: 'Georgia, "Times New Roman", serif' },
  heavy: { label: 'Heavy (Impact)', stack: 'Impact, Haettenschweiler, "Arial Black", sans-serif' },
  mono: { label: 'Monospace', stack: 'ui-monospace, Menlo, Consolas, monospace' },
  bungee: { label: 'Bungee (bundled)', stack: '"Bungee", Impact, "Arial Black", sans-serif' },
  fredoka: { label: 'Fredoka (bundled)', stack: '"Fredoka", ui-rounded, "Arial Rounded MT Bold", system-ui, sans-serif' },
  berkshire: { label: 'Berkshire Swash (bundled)', stack: '"Berkshire Swash", Georgia, serif' },
  creepster: { label: 'Creepster (bundled)', stack: '"Creepster", Impact, fantasy' },
  pacifico: { label: 'Pacifico (bundled)', stack: '"Pacifico", "Brush Script MT", cursive' },
};

/** @type {{ value: EffectName, label: string }[]} */
export const EFFECTS = [
  { value: 'none', label: 'None' },
  { value: 'snow', label: 'Snow' },
  { value: 'leaves', label: 'Autumn leaves' },
  { value: 'bats', label: 'Bats' },
  { value: 'hearts', label: 'Hearts' },
  { value: 'eggs', label: 'Easter eggs' },
  { value: 'sparkles', label: 'Sparkles' },
];

/** @type {{ value: SoundPreset, label: string }[]} */
export const SOUNDS = [
  { value: 'classic', label: 'Classic fanfare' },
  { value: 'chimes', label: 'Chimes' },
  { value: 'spooky', label: 'Spooky' },
  { value: 'none', label: 'No sound' },
];

/** @type {ThemeConfig} */
const classic = {
  id: 'classic',
  name: 'Classic',
  builtIn: true,
  colors: {
    background: '#1d1240',
    surface: '#2e1d5e',
    primary: '#ffcc33',
    accent: '#ff4f8b',
    text: '#ffffff',
    reelBg: '#fffaf0',
    reelText: '#2a1b4f',
    reelFrame: '#ffcc33',
    button: '#ff4f8b',
    buttonText: '#ffffff',
  },
  fonts: { display: 'bungee', body: 'system' },
  backgroundImageId: null,
  logoImageId: null,
  title: 'Spin & Win',
  subtitle: 'Press the button and see what you win!',
  effect: 'sparkles',
  confettiColors: ['#ffcc33', '#ff4f8b', '#4fd1ff', '#7cff6b', '#ffffff'],
  sound: 'classic',
  customWinSoundId: null,
};

/** @type {ThemeConfig[]} */
export const PRESETS = [
  classic,
  {
    ...classic,
    id: 'christmas',
    name: 'Christmas',
    colors: {
      background: '#0d3b2c',
      surface: '#145a41',
      primary: '#f4c430',
      accent: '#e63946',
      text: '#fdf6e3',
      reelBg: '#fffaf0',
      reelText: '#7a1020',
      reelFrame: '#d4a72c',
      button: '#d62828',
      buttonText: '#ffffff',
    },
    fonts: { display: 'berkshire', body: 'system' },
    title: 'Christmas Prize Draw',
    subtitle: 'Spin the reel for a festive treat!',
    effect: 'snow',
    confettiColors: ['#e63946', '#f4c430', '#ffffff', '#2a9d8f', '#8ecae6'],
    sound: 'chimes',
  },
  {
    ...classic,
    id: 'halloween',
    name: 'Halloween',
    colors: {
      background: '#130b1f',
      surface: '#2b1642',
      primary: '#ff7a18',
      accent: '#9be564',
      text: '#f6ecff',
      reelBg: '#f7ead0',
      reelText: '#2b1642',
      reelFrame: '#ff7a18',
      button: '#ff7a18',
      buttonText: '#1a0d2a',
    },
    fonts: { display: 'creepster', body: 'system' },
    title: 'Trick or Treat!',
    subtitle: 'Dare to spin the reel…',
    effect: 'bats',
    confettiColors: ['#ff7a18', '#9be564', '#a855f7', '#111111', '#fef3c7'],
    sound: 'spooky',
  },
  {
    ...classic,
    id: 'easter',
    name: 'Easter',
    colors: {
      background: '#e6f6ff',
      surface: '#ffffff',
      primary: '#8b5cf6',
      accent: '#f15bb5',
      text: '#3b2a5c',
      reelBg: '#fffef6',
      reelText: '#3b2a5c',
      reelFrame: '#a78bfa',
      button: '#00a6e0',
      buttonText: '#ffffff',
    },
    fonts: { display: 'fredoka', body: 'rounded' },
    title: 'Easter Egg Hunt',
    subtitle: 'Spin to find your egg-cellent prize!',
    effect: 'eggs',
    confettiColors: ['#f15bb5', '#fee440', '#00bbf9', '#00f5d4', '#9b5de5'],
    sound: 'chimes',
  },
  {
    ...classic,
    id: 'valentine',
    name: "Valentine's",
    colors: {
      background: '#3d0a1f',
      surface: '#5e1232',
      primary: '#ff8fab',
      accent: '#e5195a',
      text: '#fff0f3',
      reelBg: '#fff0f3',
      reelText: '#7a1236',
      reelFrame: '#ff4d6d',
      button: '#ff4d6d',
      buttonText: '#ffffff',
    },
    fonts: { display: 'pacifico', body: 'system' },
    title: 'Sweetheart Spin',
    subtitle: 'A little something for someone sweet',
    effect: 'hearts',
    confettiColors: ['#ff4d6d', '#ff8fab', '#ffd6e0', '#ffffff', '#c9184a'],
    sound: 'chimes',
  },
];

export const DEFAULT_THEME_ID = 'classic';

/**
 * Fills in any missing fields from the Classic preset (e.g. themes saved by an older
 * version, or imported files).
 * @param {any} t
 * @returns {ThemeConfig}
 */
export function normalizeTheme(t) {
  return {
    ...classic,
    ...t,
    builtIn: t?.builtIn === true, // never inherit "built-in" from the Classic defaults
    colors: { ...classic.colors, ...(t?.colors ?? {}) },
    fonts: { ...classic.fonts, ...(t?.fonts ?? {}) },
    confettiColors: Array.isArray(t?.confettiColors) && t.confettiColors.length ? t.confettiColors : classic.confettiColors,
  };
}

/** @param {string} id */
export function getPreset(id) {
  return PRESETS.find((p) => p.id === id) ?? null;
}

/**
 * Finds a theme by id: a built-in preset or a saved custom one. Falls back to Classic.
 * @param {Repo} repo
 * @param {string | null | undefined} id
 * @returns {Promise<ThemeConfig>}
 */
export async function loadTheme(repo, id) {
  if (id) {
    const preset = getPreset(id);
    if (preset) return preset;
    const custom = await repo.getCustomTheme(id);
    if (custom) return normalizeTheme(custom);
  }
  return classic;
}

/**
 * Every theme: built-in first, then custom ones.
 * @param {Repo} repo
 * @returns {Promise<ThemeConfig[]>}
 */
export async function listAllThemes(repo) {
  const custom = (await repo.listCustomThemes()).map(normalizeTheme);
  return [...PRESETS, ...custom];
}
