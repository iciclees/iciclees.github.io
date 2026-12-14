// @ts-check
import { h } from './dom.js';

/**
 * A number field with − and + buttons (big enough for fingers on an iPad).
 * @param {object} o
 * @param {number} o.value
 * @param {number} [o.min]
 * @param {number} [o.max]
 * @param {number} [o.step]
 * @param {boolean} [o.decimals] allow non-integers (weights)
 * @param {(v: number) => void} [o.onChange]
 * @param {string} [o.label] accessible name
 */
export function stepper(o) {
  const min = o.min ?? -Infinity;
  const max = o.max ?? Infinity;
  const step = o.step ?? 1;
  const input = h('input', { type: 'number', inputmode: o.decimals ? 'decimal' : 'numeric', step: String(o.decimals ? 'any' : step), value: String(o.value), 'aria-label': o.label ?? '' });
  /** @param {number} v */
  const clamp = (v) => Math.min(max, Math.max(min, o.decimals ? Math.round(v * 100) / 100 : Math.round(v)));
  const read = () => {
    const v = Number(input.value);
    return Number.isFinite(v) ? clamp(v) : clamp(o.value);
  };
  /** @param {number} v */
  const set = (v) => {
    input.value = String(clamp(v));
    o.onChange?.(read());
  };
  input.addEventListener('change', () => set(read()));
  const el = h('div', { class: 'stepper' },
    h('button', { type: 'button', class: 'secondary', 'aria-label': 'decrease', onclick: () => set(read() - step) }, '−'),
    input,
    h('button', { type: 'button', class: 'secondary', 'aria-label': 'increase', onclick: () => set(read() + step) }, '+'),
  );
  return {
    el,
    input,
    get value() {
      return read();
    },
    set value(v) {
      input.value = String(clamp(v));
    },
  };
}
