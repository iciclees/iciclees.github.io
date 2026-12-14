// @ts-check
/**
 * The player-facing game screen: title, reel, name box (off / optional / required), SPIN button.
 *
 * Spin sequence (see PLAN.md, "Draw"):
 *   1. lock the button   2. check stock   3. draw + save the spin in one transaction
 *   4. animate the reel to the saved prize   5. show the result   6. "Next player" unlocks
 * Because the award is saved before the animation, reloading mid-spin is harmless.
 */
import { h, prizeVisual, replaceChildren } from '../ui/dom.js';
import { Reel } from './reel.js';
import { showResult } from './resultOverlay.js';
import { sound } from './audio.js';
import { keepScreenAwake, fullscreen } from './wakelock.js';
import { applyTheme } from '../theme/apply.js';
import { loadTheme, DEFAULT_THEME_ID } from '../theme/presets.js';
import { availability, drawPrize, drawableLines } from '../domain/draw.js';
import { buildStrip } from '../domain/strip.js';
import { findPreviousWin, lastValidSpin } from '../domain/reducer.js';
import { nameModeOf } from '../domain/eventSettings.js';
import { cryptoRandom } from '../util/random.js';
import { confirmDialog } from '../ui/confirm.js';
import { toast } from '../ui/toast.js';

/** @typedef {import('../main.js').AppContext} AppContext */
/** @typedef {import('../domain/types.js').EventState} EventState */
/** @typedef {import('../domain/types.js').EventRecord} EventRecord */
/** @typedef {import('../domain/types.js').ThemeConfig} ThemeConfig */
/** @typedef {import('../domain/types.js').GlobalSettings} GlobalSettings */
/** @typedef {import('../domain/types.js').NameMode} NameMode */

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * @param {HTMLElement} root
 * @param {AppContext} ctx
 */
export async function render(root, ctx) {
  const { repo } = ctx;
  document.body.className = 'mode-game';

  // Parts that stay for the life of the screen.
  const canvas = h('canvas', { class: 'decor-canvas', 'aria-hidden': 'true' });
  const content = h('div', { class: 'game-content' });
  const hotspot = h('div', { class: 'admin-hotspot', 'aria-hidden': 'true' });
  const muteBtn = h('button', { type: 'button', class: 'icon-btn', title: 'Sound on/off' });
  const fsBtn = h('button', { type: 'button', class: 'icon-btn', title: 'Full screen', hidden: !fullscreen.supported }, '⛶');
  const nameInput = h('input', { type: 'text', class: 'name-input', maxlength: '40', autocomplete: 'off', enterkeyhint: 'go' });
  // Shown when SPIN is pressed with an empty name while the event requires one.
  // role="alert" makes screen readers announce it as soon as it appears.
  const nameNote = h('div', { class: 'status-note', role: 'alert', hidden: true }, 'Please enter your name to spin');
  const screenEl = h('div', { class: 'game-screen' },
    h('div', { class: 'bg-image' }), canvas, content, hotspot, h('div', { class: 'game-controls' }, muteBtn, fsBtn));
  replaceChildren(root, screenEl);

  const releaseWake = keepScreenAwake();
  let stopDecor = () => {};
  let themeKey = '';
  let busy = false; // true from SPIN press until "Next player" (data changes wait until then)
  let destroyed = false;
  let fastSpin = false; // ?debug
  let autoStop = false;
  /** @type {Reel | null} */
  let reel = null;
  /** @type {string | null} the prize on the reel's centre line */
  let reelCenter = null;
  /** @type {HTMLButtonElement | null} */
  let spinBtn = null;

  /** @type {GlobalSettings} */
  let settings;
  /** @type {EventRecord | null} */
  let event = null;
  /** @type {EventState | null} */
  let state = null;
  /** @type {ThemeConfig} */
  let theme;
  let practice = false;
  /** @type {NameMode} */
  let nameMode = 'optional';
  /** @type {Map<string, string | null>} image id -> URL */
  const urls = new Map();

  ctx.gate.attachHoldGesture(hotspot, async () => {
    if (busy) {
      toast('Finish this spin first, then hold the corner again.');
      return;
    }
    if (await ctx.gate.requestAccess()) ctx.navigate('/admin');
  });
  muteBtn.addEventListener('click', async () => {
    sound.unlock();
    await repo.saveSettings({ soundOn: !settings.soundOn });
  });
  fsBtn.addEventListener('click', () => fullscreen.toggle());
  nameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      spinBtn?.click();
    }
  });
  nameInput.addEventListener('input', () => {
    if (nameInput.value.trim()) nameNote.hidden = true;
  });

  async function load() {
    settings = await repo.getSettings();
    event = await repo.getActiveEvent();
    state = event ? await repo.getEventState(event.id) : null;
    theme = await loadTheme(repo, event?.themeId ?? DEFAULT_THEME_ID);
    practice = await repo.getKV('practiceMode', false);
    sound.muted = !settings.soundOn;
    for (const l of state?.lines ?? []) {
      if (l.imageId && !urls.has(l.imageId)) urls.set(l.imageId, await repo.getImageUrl(l.imageId));
    }
    if (theme.logoImageId && !urls.has(theme.logoImageId)) urls.set(theme.logoImageId, await repo.getImageUrl(theme.logoImageId));
    const key = JSON.stringify(theme);
    if (key !== themeKey) {
      themeKey = key;
      stopDecor();
      stopDecor = await applyTheme(theme, { repo, canvas });
    }
  }

  /** @param {string} lineId */
  function renderCell(lineId) {
    const l = state?.lineById.get(lineId);
    if (!l) return h('div', { class: 'cell-inner empty' });
    return h('div', { class: 'cell-inner' },
      prizeVisual(l.imageId ? urls.get(l.imageId) ?? null : null, l.emoji, 'cell-visual'),
      h('span', { class: 'cell-name' }, l.name));
  }

  function header() {
    const logoUrl = theme.logoImageId ? urls.get(theme.logoImageId) : null;
    return h('header', { class: 'game-header' },
      logoUrl ? h('img', { class: 'game-logo', src: logoUrl, alt: '' }) : null,
      h('h1', { class: 'game-title' }, event?.titleOverride || theme.title),
      h('p', { class: 'game-subtitle' }, event?.subtitleOverride || theme.subtitle));
  }

  /** Rebuilds the visible content from the loaded data. */
  function build() {
    if (destroyed) return;
    muteBtn.textContent = settings.soundOn ? '🔊' : '🔇';
    muteBtn.setAttribute('aria-label', settings.soundOn ? 'Mute' : 'Unmute');
    const hadFocus = document.activeElement === nameInput;
    reel?.destroy();
    reel = null;
    spinBtn = null;

    if (!event || !state) {
      replaceChildren(content, header(), h('div', { class: 'idle-message' },
        h('div', { class: 'big-emoji' }, '🎁'), h('h2', null, 'Come back soon!'), h('p', null, 'There is no prize draw running right now.')));
      return;
    }

    const avail = availability(state);
    const last = lastValidSpin(state);
    const lastNote = last
      ? h('div', { class: 'last-winner' }, last.playerName ? `Last winner: ${last.playerName} · ${last.prizeName}` : `Last prize: ${last.prizeName}`)
      : null;

    if (avail === 'empty') {
      replaceChildren(content, header(), h('div', { class: 'idle-message' },
        h('div', { class: 'big-emoji' }, '🎉'), h('h2', null, 'All prizes have been claimed!'), h('p', null, 'Thank you for playing.'), lastNote));
      return;
    }

    // The reel, resting on the last prize shown (or any available one).
    reel = new Reel(renderCell);
    const pool = drawableLines(state.lines);
    const centre = reelCenter && state.lineById.has(reelCenter) ? reelCenter : pool[0]?.lineId ?? state.lines[0]?.lineId ?? null;
    const others = pool.filter((l) => l.lineId !== centre).map((l) => l.lineId);
    reel.showStatic(others[0] ?? centre, centre, others[1] ?? others[0] ?? centre);

    spinBtn = h('button', { type: 'button', class: 'spin-btn', disabled: avail !== 'ok' }, 'SPIN');
    spinBtn.addEventListener('click', () => doSpin());

    const showRemaining = event.settings.showRemaining ?? settings.showRemaining;
    nameMode = nameModeOf(event.settings);
    const showName = nameMode !== 'off';
    const nameLabel = nameMode === 'required' ? 'Your name' : 'Your name (optional)';
    nameInput.placeholder = nameLabel;
    nameInput.setAttribute('aria-label', nameLabel);
    nameInput.required = nameMode === 'required';
    if (nameMode !== 'required') nameNote.hidden = true;
    const remainingPanel = showRemaining
      ? h('aside', { class: 'remaining-panel' },
          h('h3', null, 'Prizes left'),
          h('ul', null, pool.map((l) => h('li', null,
            prizeVisual(l.imageId ? urls.get(l.imageId) ?? null : null, l.emoji, 'mini-visual'),
            h('span', { class: 'rem-name' }, l.name),
            h('span', { class: 'rem-count' }, `×${l.remaining}`)))),
          h('div', { class: 'rem-total' }, `${pool.reduce((n, l) => n + l.remaining, 0)} to win`))
      : null;

    replaceChildren(content,
      practice ? h('div', { class: 'practice-banner' }, 'PRACTICE MODE · spins don’t count') : null,
      header(),
      h('div', { class: ['stage', showRemaining && 'with-panel'] },
        h('div', { class: 'reel-column' },
          h('div', { class: 'reel-frame' }, reel.el),
          h('div', { class: 'spin-controls' },
            showName ? nameInput : null,
            spinBtn,
            nameNote,
            avail === 'held' ? h('div', { class: 'status-note' }, 'No prizes available right now') : null,
            lastNote)),
        remainingPanel),
      ctx.debug ? debugPanel() : null,
    );
    reel.measure();
    if (hadFocus && showName) nameInput.focus();
  }

  /**
   * Runs one spin, from the press to "Next player".
   * @param {{ auto?: boolean }} [opts] auto: debug auto-spin (no name, quick dismiss)
   */
  async function doSpin(opts = {}) {
    if (busy || !event || !reel || !spinBtn) return;
    // Required name missing: point at the box instead of spinning (practice included,
    // so a rehearsal behaves like the real thing). The button stays enabled so a
    // player who taps it learns why nothing happened.
    if (!opts.auto && nameMode === 'required' && !nameInput.value.trim()) {
      nameNote.hidden = false;
      nameInput.focus();
      return;
    }
    busy = true;
    spinBtn.disabled = true;
    spinBtn.classList.add('pressed');
    sound.unlock(); // must happen during the tap, for iPad Safari
    const currentReel = reel;
    try {
      const fresh = await repo.getEventState(event.id);
      if (availability(fresh) !== 'ok') return;
      // A hidden box never contributes a leftover value. Debug auto-spins use a fixed
      // name when one is required, and skip the "already a winner" question.
      const name = opts.auto ? (nameMode === 'required' ? 'Auto spin' : '') : nameMode === 'off' ? '' : nameInput.value.trim();

      if (name && !practice && !opts.auto) {
        const prev = findPreviousWin(fresh, name);
        if (prev) {
          const go = await confirmDialog({
            title: 'Already a winner',
            message: `${prev.playerName} already won ${prev.prizeName}. Spin anyway?`,
            confirmLabel: 'Spin anyway',
          });
          if (!go) return;
        }
      }

      /** @type {string} */
      let winnerId;
      /** @type {EventState} */
      let before;
      if (practice) {
        const d = drawPrize(fresh, cryptoRandom); // practice: nothing is saved
        if (!d.ok) return;
        winnerId = d.line.lineId;
        before = fresh;
      } else {
        const r = await repo.spin(event.id, name); // saved BEFORE the animation
        winnerId = r.line.lineId;
        before = r.before;
      }
      state = before; // the reel draws cells from the pre-spin state

      const strip = buildStrip(before, winnerId, cryptoRandom, { startLineId: currentReel.centerId });
      await currentReel.spin({
        cells: strip.cells,
        startIndex: strip.startIndex,
        stopIndex: strip.stopIndex,
        durationMs: fastSpin ? 300 : settings.spinDurationMs,
        reducedMotion: reducedMotion(),
        onTick: () => sound.tick(theme.sound),
      });
      reelCenter = winnerId;

      const line = /** @type {import('../domain/types.js').LineState} */ (before.lineById.get(winnerId));
      const custom = theme.customWinSoundId ? (await repo.getImage(theme.customWinSoundId))?.blob ?? null : null;
      sound.win(theme.sound, custom, theme.customWinSoundId ?? undefined);
      await showResult({
        prizeName: line.name,
        imageUrl: line.imageId ? urls.get(line.imageId) ?? null : null,
        emoji: line.emoji,
        playerName: name,
        practice,
        confettiColors: theme.confettiColors,
        autoDismissSec: opts.auto ? 0.15 : settings.autoDismissSec,
      });
      nameInput.value = '';
    } catch (err) {
      console.error(err);
      toast(err instanceof Error ? err.message : String(err), 'error', 5000);
    } finally {
      busy = false;
      if (!destroyed) {
        await load();
        build();
      }
    }
  }

  function debugPanel() {
    const count = h('input', { type: 'number', value: '10', min: '1', class: 'debug-count', 'aria-label': 'spins' });
    const fast = h('input', { type: 'checkbox', checked: fastSpin, onchange: () => (fastSpin = fast.checked) });
    return h('div', { class: 'debug-panel' },
      h('strong', null, 'Debug'),
      h('label', null, fast, ' Fast spin (0.3 s)'),
      h('label', null, 'Auto-spin ', count, ' times'),
      h('button', { type: 'button', class: 'debug-auto', onclick: () => autoSpin(Number(count.value) || 1) }, 'Go'),
      h('button', { type: 'button', class: 'debug-stop', onclick: () => (autoStop = true) }, 'Stop'));
  }

  /** @param {number} n */
  async function autoSpin(n) {
    autoStop = false;
    const wasFast = fastSpin;
    fastSpin = true;
    for (let i = 0; i < n && !autoStop && !destroyed; i++) {
      if (!state || availability(state) !== 'ok') break;
      await doSpin({ auto: true });
    }
    fastSpin = wasFast;
    build();
  }

  // Data changed (e.g. the spin we just saved): rebuild, unless a spin is in progress;
  // doSpin rebuilds itself once "Next player" is tapped.
  ctx.onChange(() => {
    if (!busy) load().then(build);
  });

  await load();
  build();

  return () => {
    destroyed = true;
    stopDecor();
    releaseWake();
    reel?.destroy();
  };
}
