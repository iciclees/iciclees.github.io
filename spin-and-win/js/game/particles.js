// @ts-check
/**
 * One small canvas particle engine, shared by the confetti burst and the theme
 * decorations (snow, leaves, bats, hearts, eggs, sparkles).
 *
 * A <canvas> is a bitmap the page draws on with code. Each animation frame
 * (requestAnimationFrame, ~60 times a second) we move every particle and redraw.
 */

/** @typedef {import('../domain/types.js').EffectName} EffectName */

/**
 * @typedef {object} Particle
 * @property {number} x
 * @property {number} y
 * @property {number} vx         px/s
 * @property {number} vy         px/s
 * @property {number} [ay]       gravity, px/s²
 * @property {number} [drag]     0..1 velocity kept per second (air resistance)
 * @property {number} rot        radians
 * @property {number} vr         radians/s
 * @property {number} size       px
 * @property {number} age        s
 * @property {number} life       s (Infinity = until it leaves the screen)
 * @property {number} alpha
 * @property {number} [sway]     sideways wobble amplitude, px/s
 * @property {number} [phase]    wobble phase
 * @property {number} [twinkle]  >0: alpha pulses at this rate
 * @property {number} [flap]     >0: squashes vertically at this rate (bats)
 * @property {boolean} [flutter] confetti: squash with rotation (paper flipping over)
 * @property {string} [color]
 * @property {'rect' | 'circle' | 'sprite'} kind
 * @property {HTMLCanvasElement} [sprite]
 */

const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export class ParticleEngine {
  /** @param {HTMLCanvasElement} canvas */
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
    /** @type {Particle[]} */
    this.particles = [];
    /** @type {((dt: number, engine: ParticleEngine) => void) | null} called every frame to add new particles */
    this.spawner = null;
    this.width = 0;
    this.height = 0;
    this.running = false;
    this.last = 0;
    this.frame = 0;
    this.resize = this.resize.bind(this);
    this.tick = this.tick.bind(this);
    this.observer = new ResizeObserver(this.resize);
    this.observer.observe(canvas);
    this.resize();
  }

  /** Matches the bitmap size to the element's size (sharp on high-DPI screens). */
  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const r = this.canvas.getBoundingClientRect();
    this.width = r.width;
    this.height = r.height;
    this.canvas.width = Math.max(1, Math.round(r.width * dpr));
    this.canvas.height = Math.max(1, Math.round(r.height * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /** @param {Particle} p */
  add(p) {
    this.particles.push(p);
    if (!this.running) this.start();
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.frame);
  }

  destroy() {
    this.stop();
    this.observer.disconnect();
    this.particles = [];
    this.spawner = null;
  }

  /** @param {number} now */
  tick(now) {
    if (!this.running) return;
    const dt = Math.min(0.05, (now - this.last) / 1000); // cap: a background tab can pause for seconds
    this.last = now;
    this.spawner?.(dt, this);
    this.update(dt);
    this.draw();
    if (this.particles.length === 0 && !this.spawner) {
      this.running = false;
      this.ctx.clearRect(0, 0, this.width, this.height);
      return;
    }
    this.frame = requestAnimationFrame(this.tick);
  }

  /** @param {number} dt */
  update(dt) {
    const w = this.width;
    const h = this.height;
    this.particles = this.particles.filter((p) => {
      p.age += dt;
      if (p.drag !== undefined) {
        const k = Math.pow(p.drag, dt);
        p.vx *= k;
        p.vy *= k;
      }
      p.vy += (p.ay ?? 0) * dt;
      const sway = p.sway ? Math.sin(p.age * 2 + (p.phase ?? 0)) * p.sway : 0;
      p.x += (p.vx + sway) * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      const m = p.size * 2 + 20;
      return p.age < p.life && p.y < h + m && p.y > -m * 3 && p.x > -m * 3 && p.x < w + m * 3;
    });
  }

  draw() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.width, this.height);
    for (const p of this.particles) {
      let alpha = p.alpha;
      if (p.twinkle) alpha *= 0.5 + 0.5 * Math.sin(p.age * p.twinkle + (p.phase ?? 0));
      if (Number.isFinite(p.life)) alpha *= Math.min(1, (p.life - p.age) / 0.6, p.age / 0.3); // fade in/out
      if (alpha <= 0.01) continue;
      ctx.globalAlpha = alpha;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      if (p.flutter) ctx.scale(1, Math.cos(p.age * 9 + (p.phase ?? 0)));
      if (p.flap) ctx.scale(1, 0.55 + 0.45 * Math.abs(Math.sin(p.age * p.flap)));
      const s = p.size;
      if (p.kind === 'sprite' && p.sprite) {
        ctx.drawImage(p.sprite, -s / 2, -s / 2, s, s);
      } else if (p.kind === 'circle') {
        ctx.fillStyle = p.color ?? '#fff';
        ctx.beginPath();
        ctx.arc(0, 0, s / 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = p.color ?? '#fff';
        ctx.fillRect(-s / 2, -s * 0.3, s, s * 0.6);
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }
}

// ----------------------------------------------------------------- sprites

/** @type {Map<string, HTMLCanvasElement>} */
const spriteCache = new Map();

/**
 * Renders an emoji once to a small off-screen canvas; drawing that bitmap each frame is
 * much cheaper than drawing text.
 * @param {string} emoji
 */
export function emojiSprite(emoji) {
  const key = 'e:' + emoji;
  let c = spriteCache.get(key);
  if (!c) {
    c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
    ctx.font = '52px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(emoji, 32, 36);
    spriteCache.set(key, c);
  }
  return c;
}

/** A pastel decorated Easter egg, drawn with shapes. @param {string} base @param {string} stripe */
function eggSprite(base, stripe) {
  const key = `egg:${base}:${stripe}`;
  let c = spriteCache.get(key);
  if (!c) {
    c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
    ctx.beginPath();
    ctx.ellipse(32, 34, 21, 28, 0, 0, Math.PI * 2);
    ctx.fillStyle = base;
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = stripe;
    ctx.lineWidth = 5;
    ctx.beginPath(); // zig-zag band
    for (let x = 6, up = true; x <= 60; x += 6, up = !up) ctx.lineTo(x, up ? 26 : 34);
    ctx.stroke();
    ctx.fillStyle = stripe;
    for (const [x, y] of [[22, 46], [32, 50], [42, 46], [26, 14], [38, 14]]) {
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    ctx.strokeStyle = 'rgba(0,0,0,0.12)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(32, 34, 21, 28, 0, 0, Math.PI * 2);
    ctx.stroke();
    spriteCache.set(key, c);
  }
  return c;
}

/** A four-pointed twinkle star. @param {string} color */
function starSprite(color) {
  const key = 'star:' + color;
  let c = spriteCache.get(key);
  if (!c) {
    c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
    ctx.translate(32, 32);
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 10;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const r = i % 2 === 0 ? 26 : 6;
      const a = (i * Math.PI) / 4;
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
    spriteCache.set(key, c);
  }
  return c;
}

// ---------------------------------------------------------------- effects

/** @param {number} a @param {number} b */
const rand = (a, b) => a + Math.random() * (b - a);
/** @template T @param {readonly T[]} arr @returns {T} */
const pickOne = (arr) => arr[Math.floor(Math.random() * arr.length)];

/**
 * Each decoration effect: how many particles to keep on screen (per million px²),
 * and how to make one. `initial` = scattered over the screen at start-up.
 * @type {Record<Exclude<EffectName, 'none'>, { density: number, make: (w: number, h: number, initial: boolean, colors: string[]) => Particle }>}
 */
const EFFECTS = {
  snow: {
    density: 90,
    make: (w, h, initial) => {
      const size = rand(3, 8);
      return { kind: 'circle', color: '#ffffff', x: rand(0, w), y: initial ? rand(0, h) : -10, vx: rand(-8, 8), vy: size * 7 + rand(5, 20), rot: 0, vr: 0, size, age: 0, life: Infinity, alpha: rand(0.5, 0.95), sway: rand(8, 25), phase: rand(0, 6) };
    },
  },
  leaves: {
    density: 22,
    make: (w, h, initial) => ({ kind: 'sprite', sprite: emojiSprite(pickOne(['🍂', '🍁', '🍂', '🍃'])), x: rand(0, w), y: initial ? rand(0, h) : -40, vx: rand(-15, 25), vy: rand(30, 65), rot: rand(0, 6), vr: rand(-1.5, 1.5), size: rand(24, 40), age: 0, life: Infinity, alpha: 0.9, sway: rand(20, 45), phase: rand(0, 6) }),
  },
  bats: {
    density: 9,
    make: (w, h, initial) => {
      const right = Math.random() < 0.5;
      return { kind: 'sprite', sprite: emojiSprite('🦇'), x: initial ? rand(0, w) : right ? -40 : w + 40, y: rand(h * 0.05, h * 0.85), vx: (right ? 1 : -1) * rand(50, 110), vy: rand(-8, 8), rot: 0, vr: 0, size: rand(26, 46), age: 0, life: Infinity, alpha: 0.85, flap: rand(8, 14), sway: 0 };
    },
  },
  hearts: {
    density: 18,
    make: (w, h, initial) => ({ kind: 'sprite', sprite: emojiSprite(pickOne(['💖', '💕', '❤️', '💗'])), x: rand(0, w), y: initial ? rand(0, h * 1.5) : h + 30, vx: rand(-6, 6), vy: -rand(25, 55), rot: rand(-0.3, 0.3), vr: rand(-0.3, 0.3), size: rand(18, 36), age: 0, life: Infinity, alpha: 0.8, sway: rand(15, 30), phase: rand(0, 6) }),
  },
  eggs: {
    density: 14,
    make: (w, h, initial) => {
      const pairs = [['#ffd6e7', '#f15bb5'], ['#d9f0ff', '#00a6e0'], ['#fff3b0', '#f59e0b'], ['#dcfce7', '#22c55e'], ['#ede9fe', '#8b5cf6']];
      const [base, stripe] = pickOne(pairs);
      return { kind: 'sprite', sprite: eggSprite(base, stripe), x: rand(0, w), y: initial ? rand(0, h) : -40, vx: rand(-6, 6), vy: rand(25, 50), rot: rand(-0.5, 0.5), vr: rand(-0.8, 0.8), size: rand(28, 44), age: 0, life: Infinity, alpha: 0.95, sway: rand(10, 20), phase: rand(0, 6) };
    },
  },
  sparkles: {
    density: 40,
    make: (w, h, _initial, colors) => ({ kind: 'sprite', sprite: starSprite(pickOne(colors.length ? colors : ['#ffffff'])), x: rand(0, w), y: rand(0, h), vx: 0, vy: rand(-6, -2), rot: rand(0, 1), vr: rand(-0.5, 0.5), size: rand(10, 26), age: 0, life: rand(2, 4.5), alpha: 0.9, twinkle: rand(3, 6), phase: rand(0, 6) }),
  },
};

/**
 * Starts a decoration effect on a canvas. Returns a function that stops it.
 * @param {HTMLCanvasElement} canvas
 * @param {EffectName} effect
 * @param {string[]} [colors] used by sparkles
 */
export function startDecorations(canvas, effect, colors = []) {
  if (effect === 'none' || !(effect in EFFECTS)) return () => {};
  const def = EFFECTS[/** @type {Exclude<EffectName, 'none'>} */ (effect)];
  const engine = new ParticleEngine(canvas);
  const calm = prefersReducedMotion() ? 0.35 : 1;
  const target = () => Math.max(4, Math.round((def.density * calm * engine.width * engine.height) / 1e6));
  for (let i = 0; i < target(); i++) engine.add(def.make(engine.width, engine.height, true, colors));
  let acc = 0;
  engine.spawner = (dt, e) => {
    // Top up gradually so particles enter smoothly instead of in waves.
    acc += dt;
    if (acc < 0.05) return;
    acc = 0;
    const missing = target() - e.particles.length;
    for (let i = 0; i < Math.min(missing, 2); i++) e.particles.push(def.make(e.width, e.height, false, colors));
  };
  engine.start();
  return () => engine.destroy();
}
