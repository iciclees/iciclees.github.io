// @ts-check
import { h } from './dom.js';

/** @typedef {import('./dom.js').Child} Child */

/**
 * @typedef {object} ModalAction
 * @property {string} label
 * @property {'primary' | 'secondary' | 'danger'} [kind]
 * @property {() => unknown} [onClick] return false (or a promise of false) to keep the modal open
 */

/**
 * @typedef {object} ModalOptions
 * @property {string} title
 * @property {Child} body
 * @property {ModalAction[]} [actions]
 * @property {boolean} [dismissible]   Escape / backdrop click closes it (default true)
 * @property {string} [className]
 * @property {() => void} [onClose]
 */

/**
 * Opens a dialog over the page.
 * @param {ModalOptions} opts
 * @returns {{ el: HTMLElement, close: () => void }}
 */
export function openModal(opts) {
  const dismissible = opts.dismissible ?? true;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey, true);
    backdrop.remove();
    opts.onClose?.();
  };
  /** @param {KeyboardEvent} e */
  const onKey = (e) => {
    if (e.key === 'Escape' && dismissible) {
      e.stopPropagation();
      close();
    }
  };

  const footer = h('div', { class: 'modal-footer' },
    (opts.actions ?? [{ label: 'Close', kind: 'secondary' }]).map((a) => {
      const btn = h('button', { class: a.kind ?? 'secondary', type: 'button' }, a.label);
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          const keep = a.onClick ? await a.onClick() : undefined;
          if (keep !== false) close();
        } finally {
          btn.disabled = false;
        }
      });
      return btn;
    }),
  );
  const dialog = h('div', { class: ['modal', opts.className], role: 'dialog', 'aria-modal': 'true' },
    h('h2', { class: 'modal-title' }, opts.title),
    h('div', { class: 'modal-body' }, opts.body),
    footer,
  );
  const backdrop = h('div', { class: 'modal-backdrop' }, dialog);
  backdrop.addEventListener('mousedown', (e) => {
    if (e.target === backdrop && dismissible) close();
  });
  document.addEventListener('keydown', onKey, true);
  document.body.appendChild(backdrop);

  // Focus the first field, or the main button.
  const first = /** @type {HTMLElement | null} */ (dialog.querySelector('input:not([type=hidden]), select, textarea') ?? footer.querySelector('.primary, .danger'));
  setTimeout(() => first?.focus(), 30);
  return { el: dialog, close };
}
