// @ts-check
/**
 * `h(tag, props, ...children)`: builds DOM elements in code, like a tiny React without
 * the virtual DOM. Example:
 *   h('button', { class: 'primary', onclick: () => go() }, 'Start')
 *
 * Props:
 *   class / className  → element.className
 *   style              → a CSS string, or an object of properties ({ '--x': '1', color: 'red' })
 *   dataset            → data-* attributes
 *   onclick, oninput…  → event listeners (any prop starting with "on" whose value is a function)
 *   value, checked, disabled, selected, hidden… → set as properties
 *   anything else      → setAttribute (skipped when null/undefined/false)
 * Children may be strings, numbers, nodes, arrays, or null/false (skipped).
 */

/** @typedef {Node | string | number | null | undefined | false | readonly any[]} Child  (arrays hold more Children) */
/** @typedef {Record<string, any>} Props */

const PROPS = new Set(['value', 'checked', 'disabled', 'selected', 'hidden', 'readOnly', 'multiple', 'type', 'min', 'max', 'step', 'placeholder', 'autofocus']);

/**
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag
 * @param {Props | null} [props]
 * @param {...Child} children
 * @returns {HTMLElementTagNameMap[K]}
 */
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  if (props) setProps(el, props);
  append(el, children);
  return el;
}

/** @param {HTMLElement} el @param {Props} props */
function setProps(el, props) {
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null) continue;
    if (key === 'class' || key === 'className') {
      el.className = Array.isArray(value) ? value.filter(Boolean).join(' ') : String(value);
    } else if (key === 'style') {
      if (typeof value === 'string') el.style.cssText = value;
      else for (const [k, v] of Object.entries(value)) {
        if (v === null || v === undefined) continue;
        if (k.startsWith('--')) el.style.setProperty(k, String(v));
        else /** @type {any} */ (el.style)[k] = v;
      }
    } else if (key === 'dataset') {
      for (const [k, v] of Object.entries(value)) el.dataset[k] = String(v);
    } else if (key.startsWith('on') && typeof value === 'function') {
      el.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (PROPS.has(key)) {
      /** @type {any} */ (el)[key] = value;
    } else if (value !== false) {
      el.setAttribute(key, value === true ? '' : String(value));
    }
  }
}

/** Appends children (flattening arrays, skipping empties). @param {Node} el @param {Child[]} children */
export function append(el, children) {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else el.appendChild(typeof c === 'object' ? /** @type {Node} */ (c) : document.createTextNode(String(c)));
  }
}

/** Like element.append, but skips null/false and flattens arrays. @param {Node} el @param {...Child} children */
export function add(el, ...children) {
  append(el, children);
}

/** Removes every child. @param {Node} el */
export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
}

/** Replaces all children of `el`. @param {Node} el @param {...Child} children */
export function replaceChildren(el, ...children) {
  clear(el);
  append(el, children);
}

/** Escape hatch for icons and similar: an element from trusted markup. @param {string} html */
export function fromHtml(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return /** @type {Element} */ (t.content.firstElementChild);
}

/** Shows a prize visual: its image if it has one, otherwise its emoji, otherwise a gift.
 * @param {string | null} imageUrl @param {string | null} emoji @param {string} [cls] */
export function prizeVisual(imageUrl, emoji, cls = 'prize-visual') {
  if (imageUrl) return h('img', { class: cls, src: imageUrl, alt: '', draggable: 'false' });
  return h('span', { class: cls + ' emoji', 'aria-hidden': 'true' }, emoji || '🎁');
}

/** Formats a timestamp as a local date + time. @param {number} ts */
export function fmtDateTime(ts) {
  return new Date(ts).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

/** @param {number} ts */
export function fmtTime(ts) {
  return new Date(ts).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}
