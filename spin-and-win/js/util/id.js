// @ts-check
/**
 * Unique ids for records. Time-prefixed so they sort roughly by creation time,
 * followed by 64 random bits from crypto.getRandomValues (which, unlike
 * crypto.randomUUID, also works on plain-HTTP pages).
 * @param {string} [prefix] short readable tag, e.g. 'ev' for events
 */
export function newId(prefix = '') {
  const rand = new Uint32Array(2);
  crypto.getRandomValues(rand);
  const hex = Array.from(rand, (n) => n.toString(16).padStart(8, '0')).join('');
  return (prefix ? prefix + '_' : '') + Date.now().toString(36) + hex;
}

/** Random hex string of `bytes` bytes. @param {number} bytes */
export function randomHex(bytes) {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}
