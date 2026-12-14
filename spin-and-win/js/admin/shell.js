// @ts-check
/**
 * The frame around every admin screen: top bar with navigation and "Return to game".
 */
import { h, replaceChildren } from '../ui/dom.js';

/** @typedef {import('../main.js').AppContext} AppContext */
/** @typedef {import('../ui/dom.js').Child} Child */

const NAV = [
  ['/admin', 'Dashboard'],
  ['/admin/events', 'Events'],
  ['/admin/catalog', 'Catalog'],
  ['/admin/themes', 'Themes'],
  ['/admin/settings', 'Settings'],
];

/**
 * Renders the admin frame into `root` and returns the content area.
 * @param {HTMLElement} root
 * @param {AppContext} ctx
 * @param {string} active path of the current section
 */
export function adminShell(root, ctx, active) {
  document.body.className = 'mode-admin';
  const content = h('main', { class: 'admin-content' });
  const nav = h('nav', { class: 'admin-nav' },
    NAV.map(([path, label]) => h('a', { href: '#' + path, class: path === active ? 'active' : '' }, label)));
  const bar = h('header', { class: 'admin-bar' },
    h('div', { class: 'admin-brand' }, '🎰 Spin & Win', h('span', { class: 'muted' }, ' admin')),
    nav,
    h('button', { type: 'button', class: 'primary return-btn', onclick: () => returnToGame(ctx) }, '▶ Return to game'));
  replaceChildren(root, h('div', { class: 'admin' }, bar, content));
  return content;
}

/** Locks admin and goes back to the game. @param {AppContext} ctx */
export function returnToGame(ctx) {
  ctx.gate.lock();
  ctx.navigate('/');
}

/**
 * A titled card.
 * @param {Child} title @param {...Child} children
 */
export function card(title, ...children) {
  return h('section', { class: 'card' }, title ? h('h2', null, title) : null, ...children);
}

/** Keeps the scroll position when a screen re-renders itself. @param {() => unknown} fn */
export async function keepScroll(fn) {
  const y = window.scrollY;
  await fn();
  window.scrollTo(0, y);
}
