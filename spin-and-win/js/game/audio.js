// @ts-check
/**
 * Sounds, made in code with the Web Audio API (no sound files needed).
 *
 * Web Audio works like a small synthesiser: oscillators (tone generators) feed gain
 * nodes (volume knobs) that feed the speakers. Browsers only allow sound to start after
 * the user has tapped something, so `unlock()` is called from the Spin button's handler.
 * Note: on an iPhone/iPad with the ring/silent switch on silent, Web Audio is muted.
 */

/** @typedef {import('../domain/types.js').SoundPreset} SoundPreset */

class SoundBoard {
  constructor() {
    /** @type {AudioContext | null} */
    this.ctx = null;
    /** @type {GainNode | null} */
    this.master = null;
    this.muted = false;
    this.lastTick = 0;
    /** @type {Map<string, AudioBuffer>} decoded custom sounds */
    this.buffers = new Map();
  }

  /** Creates/resumes the audio context. Call from a click/tap handler. */
  unlock() {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? /** @type {any} */ (window).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.6;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  /** @returns {{ ctx: AudioContext, out: GainNode } | null} */
  _ready() {
    if (this.muted || !this.ctx || !this.master) return null;
    return { ctx: this.ctx, out: this.master };
  }

  /**
   * One note with an attack/decay envelope.
   * @param {number} freq Hz
   * @param {number} start seconds from now
   * @param {number} dur seconds
   * @param {OscillatorType} type 'sine' | 'square' | 'triangle' | 'sawtooth'
   * @param {number} vol 0..1
   * @param {{ vibrato?: number, slideTo?: number }} [fx]
   */
  _note(freq, start, dur, type, vol, fx = {}) {
    const r = this._ready();
    if (!r) return;
    const t = r.ctx.currentTime + start;
    const osc = r.ctx.createOscillator();
    const g = r.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (fx.slideTo) osc.frequency.exponentialRampToValueAtTime(fx.slideTo, t + dur);
    if (fx.vibrato) {
      const lfo = r.ctx.createOscillator();
      const lfoGain = r.ctx.createGain();
      lfo.frequency.value = 6;
      lfoGain.gain.value = fx.vibrato;
      lfo.connect(lfoGain).connect(osc.frequency);
      lfo.start(t);
      lfo.stop(t + dur + 0.05);
    }
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(r.out);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  /** The click as each cell passes the centre line. @param {SoundPreset} preset */
  tick(preset = 'classic') {
    const r = this._ready();
    if (!r || preset === 'none') return;
    const now = performance.now();
    if (now - this.lastTick < 25) return; // at top speed, don't pile up clicks
    this.lastTick = now;
    const freq = preset === 'spooky' ? 520 : preset === 'chimes' ? 2100 : 1500;
    this._note(freq, 0, 0.045, preset === 'chimes' ? 'sine' : 'triangle', 0.25);
  }

  /**
   * The win sound for a theme. A custom sound (an uploaded audio file) wins over the preset.
   * @param {SoundPreset} preset
   * @param {Blob | null} [custom]
   * @param {string} [customKey] cache key for the decoded custom sound
   */
  async win(preset, custom, customKey) {
    if (!this._ready()) return;
    if (custom && customKey) {
      try {
        await this._playBlob(custom, customKey);
        return;
      } catch (err) {
        console.warn('Custom win sound could not be played, using the preset.', err);
      }
    }
    /** @type {Record<SoundPreset, () => void>} */
    const presets = {
      classic: () => {
        // Rising arpeggio, then a held major chord: ta-da!
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this._note(f, i * 0.11, 0.18, 'square', 0.18));
        [523.25, 659.25, 783.99, 1046.5].forEach((f) => this._note(f, 0.48, 0.9, 'triangle', 0.22));
        this._note(1318.5, 0.48, 0.9, 'square', 0.08);
      },
      chimes: () => {
        // Bells: each note plus an inharmonic overtone, ringing out.
        [783.99, 987.77, 1174.66, 1567.98].forEach((f, i) => {
          this._note(f, i * 0.16, 1.6, 'sine', 0.3);
          this._note(f * 2.76, i * 0.16, 0.7, 'sine', 0.06);
        });
        this._note(1567.98, 0.8, 2.0, 'sine', 0.25);
      },
      spooky: () => {
        // Wobbly minor arpeggio over a low drone, ending in a ghostly swoop.
        this._note(110, 0, 2.2, 'sawtooth', 0.07, { vibrato: 3 });
        [220, 261.63, 329.63, 415.3].forEach((f, i) => this._note(f, i * 0.18, 0.5, 'triangle', 0.22, { vibrato: 8 }));
        this._note(880, 0.8, 1.3, 'sine', 0.18, { vibrato: 25, slideTo: 330 });
      },
      none: () => {},
    };
    presets[preset]?.();
  }

  /** @param {Blob} blob @param {string} key */
  async _playBlob(blob, key) {
    const r = this._ready();
    if (!r) return;
    let buf = this.buffers.get(key);
    if (!buf) {
      buf = await r.ctx.decodeAudioData(await blob.arrayBuffer());
      this.buffers.set(key, buf);
    }
    const src = r.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(r.out);
    src.start();
  }
}

/** The app's one sound board. */
export const sound = new SoundBoard();
