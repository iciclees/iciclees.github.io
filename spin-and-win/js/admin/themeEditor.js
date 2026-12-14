// @ts-check
/**
 * Theme editor: every theme field, with a live preview of the game screen.
 * Built-in themes open read-only (duplicate to edit). New themes and duplicates start as
 * an unsaved draft (kept in sessionStorage) until "Save" is pressed.
 */
import { h, add, replaceChildren, prizeVisual } from '../ui/dom.js';
import { adminShell, card } from './shell.js';
import { DRAFT_KEY, editCopy } from './themes.js';
import { FONT_CHOICES, EFFECTS, SOUNDS, getPreset, normalizeTheme } from '../theme/presets.js';
import { applyTheme } from '../theme/apply.js';
import { imagePicker } from '../ui/imagePicker.js';
import { Reel } from '../game/reel.js';
import { sound } from '../game/audio.js';
import { fireConfetti } from '../game/confetti.js';
import { deriveEventState } from '../domain/reducer.js';
import { buildStrip } from '../domain/strip.js';
import { drawPrize } from '../domain/draw.js';
import { cryptoRandom } from '../util/random.js';
import { confirmDialog } from '../ui/confirm.js';
import { guard, toast } from '../ui/toast.js';

/** @typedef {import('../main.js').AppContext} AppContext */
/** @typedef {import('../domain/types.js').ThemeConfig} ThemeConfig */
/** @typedef {import('../domain/types.js').ThemeColors} ThemeColors */

/** @type {[keyof ThemeColors, string][]} */
const COLOR_FIELDS = [
  ['background', 'Background'],
  ['surface', 'Panels'],
  ['primary', 'Title'],
  ['accent', 'Accent'],
  ['text', 'Text'],
  ['reelBg', 'Reel background'],
  ['reelText', 'Reel text'],
  ['reelFrame', 'Reel frame'],
  ['button', 'Spin button'],
  ['buttonText', 'Spin button text'],
];

/** @type {[string, string, number][]} */
const SAMPLE_PRIZES = [['🍫', 'Chocolate bar', 6], ['🍭', 'Lollipop', 8], ['🧸', 'Teddy bear', 2], ['🍪', 'Cookies', 5]];
/** @type {import('../domain/types.js').LogEntry[]} */
const SAMPLE_LOG = SAMPLE_PRIZES.map(([emoji, name, count], i) => ({
  id: `s${i}`, eventId: 'preview', seq: i + 1, ts: 0, type: 'prize_added',
  payload: { lineId: `p${i}`, catalogId: null, nameSnapshot: name, imageIdSnapshot: null, emojiSnapshot: emoji, count, weight: 1 },
}));
SAMPLE_LOG.push({ id: 'go', eventId: 'preview', seq: 99, ts: 0, type: 'event_started', payload: {} });
/** Sample prizes for the preview reel. */
const SAMPLE = deriveEventState(SAMPLE_LOG);

const MAX_SOUND_BYTES = 2 * 1024 * 1024;

/** @param {HTMLElement} root @param {AppContext} ctx */
export async function render(root, ctx) {
  const { repo } = ctx;
  const id = ctx.route.params.id;
  const content = adminShell(root, ctx, '/admin/themes');

  /** @type {ThemeConfig | null} */
  let source = null;
  let isDraft = false;
  if (id === 'draft') {
    const raw = sessionStorage.getItem(DRAFT_KEY);
    if (raw) {
      source = normalizeTheme(JSON.parse(raw));
      isDraft = true;
    }
  } else {
    source = getPreset(id) ?? ((await repo.getCustomTheme(id)) ? normalizeTheme(await repo.getCustomTheme(id)) : null);
  }
  if (!source) {
    add(content, card('Theme not found', h('a', { href: '#/admin/themes' }, 'Back to themes')));
    return;
  }
  const readOnly = !!source.builtIn;
  /** @type {ThemeConfig} working copy */
  const t = structuredClone(source);
  let dirty = isDraft;

  // ------------------------------------------------------------- preview
  const pvCanvas = h('canvas', { class: 'decor-canvas' });
  const pvConfetti = h('canvas', { class: 'decor-canvas confetti-layer' });
  const pvHeader = h('div');
  const reel = new Reel((lineId) => {
    const l = SAMPLE.lineById.get(lineId);
    return l ? h('div', { class: 'cell-inner' }, prizeVisual(null, l.emoji, 'cell-visual'), h('span', { class: 'cell-name' }, l.name)) : h('div');
  });
  reel.showStatic('p0', 'p1', 'p2');
  const pvSpin = h('button', { type: 'button', class: 'spin-btn' }, 'SPIN');
  const preview = h('div', { class: 'theme-preview' },
    h('div', { class: 'game-screen preview' },
      h('div', { class: 'bg-image' }), pvCanvas, pvConfetti,
      h('div', { class: 'game-content' }, pvHeader,
        h('div', { class: 'stage' }, h('div', { class: 'reel-column' },
          h('div', { class: 'reel-frame' }, reel.el),
          h('div', { class: 'spin-controls' }, pvSpin))))));

  let stopDecor = () => {};
  let decorKey = '';
  const updatePreview = async () => {
    const key = t.effect + t.confettiColors.join();
    if (key !== decorKey) {
      decorKey = key;
      stopDecor();
      stopDecor = await applyTheme(t, { repo, root: preview, canvas: pvCanvas });
    } else {
      await applyTheme(t, { repo, root: preview });
    }
    const logo = await repo.getImageUrl(t.logoImageId);
    replaceChildren(pvHeader, h('header', { class: 'game-header' },
      logo ? h('img', { class: 'game-logo', src: logo, alt: '' }) : null,
      h('h1', { class: 'game-title' }, t.title),
      h('p', { class: 'game-subtitle' }, t.subtitle)));
  };
  /** @type {number | undefined} */
  let pending;
  const changed = () => {
    dirty = true;
    clearTimeout(pending);
    pending = window.setTimeout(updatePreview, 60);
  };

  let spinning = false;
  pvSpin.addEventListener('click', async () => {
    if (spinning) return;
    spinning = true;
    sound.unlock();
    sound.muted = false;
    const d = drawPrize(SAMPLE, cryptoRandom);
    if (d.ok) {
      const strip = buildStrip(SAMPLE, d.line.lineId, cryptoRandom, { startLineId: reel.centerId });
      await reel.spin({ ...strip, durationMs: 2500, reducedMotion: false, onTick: () => sound.tick(t.sound) });
      await playWin();
      fireConfetti(pvConfetti, t.confettiColors);
    }
    spinning = false;
  });

  const playWin = async () => {
    sound.unlock();
    sound.muted = false;
    const custom = t.customWinSoundId ? (await repo.getImage(t.customWinSoundId))?.blob ?? null : null;
    sound.win(t.sound, custom, t.customWinSoundId ?? undefined);
  };

  // ------------------------------------------------------------- form
  /** @param {string} label @param {HTMLElement} input */
  const field = (label, input) => h('label', { class: 'field' }, h('span', null, label), input);
  /** @param {string} value @param {(v: string) => void} set */
  const text = (value, set) => {
    const i = h('input', { type: 'text', value, maxlength: '120' });
    i.addEventListener('input', () => {
      set(i.value);
      changed();
    });
    return i;
  };
  /** @param {{ value: string, label: string }[]} options @param {string} value @param {(v: string) => void} set */
  const select = (options, value, set) => {
    const s = h('select', null, options.map((o) => h('option', { value: o.value, selected: o.value === value }, o.label)));
    s.addEventListener('change', () => {
      set(s.value);
      changed();
    });
    return s;
  };
  const fontOptions = Object.entries(FONT_CHOICES).map(([value, f]) => ({ value, label: f.label }));

  const colorGrid = h('div', { class: 'color-grid' }, COLOR_FIELDS.map(([key, label]) => {
    const i = h('input', { type: 'color', value: t.colors[key] });
    i.addEventListener('input', () => {
      t.colors[key] = i.value;
      changed();
    });
    return h('label', { class: 'color-field' }, i, h('span', null, label));
  }));

  const confettiRow = h('div', { class: 'row wrap' });
  const drawConfetti = () => {
    replaceChildren(confettiRow,
      t.confettiColors.map((c, i) => {
        const input = h('input', { type: 'color', value: c, 'aria-label': `confetti colour ${i + 1}` });
        input.addEventListener('input', () => {
          t.confettiColors[i] = input.value;
          changed();
        });
        return h('span', { class: 'confetti-chip' }, input,
          t.confettiColors.length > 1 ? h('button', { type: 'button', class: 'chip-x', 'aria-label': 'remove', onclick: () => {
            t.confettiColors.splice(i, 1);
            drawConfetti();
            changed();
          } }, '×') : null);
      }),
      t.confettiColors.length < 8 ? h('button', { type: 'button', class: 'small secondary', onclick: () => {
        t.confettiColors.push('#ffffff');
        drawConfetti();
        changed();
      } }, '+ colour') : null,
      h('button', { type: 'button', class: 'small secondary', onclick: () => fireConfetti(pvConfetti, t.confettiColors) }, '🎉 Test'));
  };
  drawConfetti();

  const bgPicker = imagePicker(repo, { imageId: t.backgroundImageId, allowEmoji: false, maxSize: 1920, onChange: async () => {
    t.backgroundImageId = (await bgPicker.value()).imageId;
    changed();
  } });
  const logoPicker = imagePicker(repo, { imageId: t.logoImageId, allowEmoji: false, maxSize: 512, onChange: async () => {
    t.logoImageId = (await logoPicker.value()).imageId;
    changed();
  } });

  const soundStatus = h('span', { class: 'muted small' });
  const removeSound = h('button', { type: 'button', class: 'small secondary' }, 'Remove custom sound');
  const showSound = () => {
    soundStatus.textContent = t.customWinSoundId ? 'A custom win sound is set (it replaces the preset).' : 'No custom sound.';
    removeSound.hidden = !t.customWinSoundId;
  };
  removeSound.addEventListener('click', () => {
    t.customWinSoundId = null;
    showSound();
    changed();
  });
  const soundFile = h('input', { type: 'file', accept: 'audio/*', hidden: true });
  soundFile.addEventListener('change', async () => {
    const f = soundFile.files?.[0];
    soundFile.value = '';
    if (!f) return;
    if (f.size > MAX_SOUND_BYTES) {
      toast('That sound file is over 2 MB. Please use a short clip.', 'error');
      return;
    }
    t.customWinSoundId = await repo.putImage(f);
    showSound();
    changed();
  });
  showSound();

  const fields = h('fieldset', { class: 'form', disabled: readOnly },
    field('Theme name', text(t.name, (v) => (t.name = v))),
    h('div', { class: 'grid-2' },
      field('Title', text(t.title, (v) => (t.title = v))),
      field('Subtitle', text(t.subtitle, (v) => (t.subtitle = v)))),
    h('h3', null, 'Colours'), colorGrid,
    h('h3', null, 'Fonts'),
    h('div', { class: 'grid-2' },
      field('Title font', select(fontOptions, t.fonts.display, (v) => (t.fonts.display = v))),
      field('Text font', select(fontOptions, t.fonts.body, (v) => (t.fonts.body = v)))),
    h('h3', null, 'Pictures'),
    h('div', { class: 'grid-2' },
      h('div', { class: 'field' }, h('span', null, 'Background image (optional)'), bgPicker.el),
      h('div', { class: 'field' }, h('span', null, 'Logo (optional)'), logoPicker.el)),
    h('h3', null, 'Effects'),
    h('div', { class: 'grid-2' },
      field('Decoration', select(EFFECTS, t.effect, (v) => (t.effect = /** @type {any} */ (v)))),
      h('div', { class: 'field' }, h('span', null, 'Confetti colours'), confettiRow)),
    h('h3', null, 'Sound'),
    h('div', { class: 'row wrap align-end' },
      field('Sound preset', select(SOUNDS, t.sound, (v) => (t.sound = /** @type {any} */ (v)))),
      h('button', { type: 'button', class: 'secondary', onclick: playWin }, '▶ Play win sound')),
    h('div', { class: 'row wrap align-center' },
      h('button', { type: 'button', class: 'small secondary', onclick: () => soundFile.click() }, '🎵 Custom win sound…'),
      removeSound, soundFile, soundStatus));

  const save = async () => {
    if (!t.name.trim()) {
      toast('Please give the theme a name.', 'error');
      return;
    }
    const ok = await guard(async () => {
      await repo.saveTheme({ ...t, builtIn: false, name: t.name.trim() });
      return true;
    }, 'Theme saved');
    if (!ok) return;
    dirty = false;
    if (isDraft) {
      sessionStorage.removeItem(DRAFT_KEY);
      ctx.navigate(`/admin/themes/${t.id}`);
    }
  };
  const back = async () => {
    if (dirty && !readOnly) {
      const ok = await confirmDialog({ title: 'Discard changes?', message: 'Your changes to this theme have not been saved.', confirmLabel: 'Discard', danger: true });
      if (!ok) return;
    }
    ctx.navigate('/admin/themes');
  };

  add(content, 
    h('div', { class: 'page-head' },
      h('h1', null, readOnly ? `Theme: ${t.name}` : isDraft ? 'New theme' : `Edit theme: ${t.name}`),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'secondary', onclick: back }, '← Back'),
        readOnly
          ? h('button', { type: 'button', class: 'primary', onclick: () => editCopy(ctx, t, `${t.name} copy`) }, 'Duplicate to edit')
          : h('button', { type: 'button', class: 'primary', onclick: save }, 'Save theme'))),
    readOnly ? h('div', { class: 'alert' }, 'Built-in themes are read-only. Use “Duplicate to edit” to make your own version.') : null,
    h('div', { class: 'editor-layout' },
      card(null, fields),
      h('div', { class: 'preview-col' }, h('div', { class: 'muted small' }, 'Live preview · press SPIN to try it'), preview)));

  await updatePreview();
  reel.measure();

  return () => {
    clearTimeout(pending);
    stopDecor();
    reel.destroy();
  };
}
