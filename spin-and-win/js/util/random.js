// @ts-check
/**
 * Random number sources. Code that needs randomness takes an `Rng` parameter
 * (a function returning a float in [0, 1), like Math.random), so tests can pass a
 * seeded one and get repeatable results.
 */

/** @typedef {() => number} Rng */

/**
 * Cryptographically strong random float in [0, 1).
 * `crypto.getRandomValues` works on plain-HTTP pages too (unlike crypto.randomUUID),
 * so this is safe when the app is opened over the local network.
 * @type {Rng}
 */
export function cryptoRandom() {
  const buf = new Uint32Array(2);
  crypto.getRandomValues(buf);
  // 53 random bits, the full precision of a double.
  return (buf[0] * 2 ** 21 + (buf[1] >>> 11)) / 2 ** 53;
}

/**
 * Small, fast seeded generator (Mulberry32) for tests and debug tools.
 * @param {number} seed
 * @returns {Rng}
 */
export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
