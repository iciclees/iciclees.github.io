// @ts-check
/**
 * Confetti burst for the win screen, using the shared particle engine.
 */
import { ParticleEngine } from './particles.js';

/**
 * Fires confetti from two points near the bottom corners and one burst in the centre.
 * Returns a function that stops and clears it.
 * @param {HTMLCanvasElement} canvas  should cover the screen
 * @param {string[]} colors
 */
export function fireConfetti(canvas, colors) {
  const engine = new ParticleEngine(canvas);
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const w = engine.width;
  const h = engine.height;
  const palette = colors.length ? colors : ['#ffffff'];
  /** @param {number} a @param {number} b */
  const rand = (a, b) => a + Math.random() * (b - a);

  /** @param {number} x @param {number} y @param {number} angle @param {number} spread @param {number} count @param {number} speed */
  const burst = (x, y, angle, spread, count, speed) => {
    for (let i = 0; i < count; i++) {
      const a = angle + rand(-spread, spread);
      const v = rand(speed * 0.5, speed);
      engine.add({
        kind: Math.random() < 0.15 ? 'circle' : 'rect',
        color: palette[i % palette.length],
        x, y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        // Strong air drag + modest gravity: shoots up fast, then flutters down slowly.
        ay: 520,
        drag: 0.14,
        rot: rand(0, Math.PI),
        vr: rand(-8, 8),
        size: rand(8, 14),
        age: 0,
        life: rand(3.5, 5.5),
        alpha: 1,
        flutter: true,
        phase: rand(0, 6),
        sway: rand(10, 40),
      });
    }
  };

  const scale = reduced ? 0.3 : 1;
  const speed = h * 2.4;
  burst(0, h, -Math.PI / 2.8, 0.3, 90 * scale, speed);
  burst(w, h, -Math.PI + Math.PI / 2.8, 0.3, 90 * scale, speed);
  burst(w / 2, h * 0.4, -Math.PI / 2, Math.PI, 70 * scale, speed * 0.5);
  return () => engine.destroy();
}
