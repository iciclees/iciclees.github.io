// @ts-check
import { h } from './dom.js';
import { openModal } from './modal.js';

/** @typedef {import('./dom.js').Child} Child */

/**
 * Asks a yes/no question, optionally with a reason field.
 * Resolves to null when cancelled, otherwise `{ reason }` ('' without a reason field).
 * @param {object} o
 * @param {string} o.title
 * @param {Child} [o.message]
 * @param {string} [o.confirmLabel]
 * @param {string} [o.cancelLabel]
 * @param {boolean} [o.danger]
 * @param {{ label: string, placeholder?: string, initial?: string, required?: boolean }} [o.reason]
 * @returns {Promise<{ reason: string } | null>}
 */
export function confirmDialog(o) {
  return new Promise((resolve) => {
    let result = /** @type {{ reason: string } | null} */ (null);
    const input = o.reason ? h('input', { type: 'text', placeholder: o.reason.placeholder ?? '', value: o.reason.initial ?? '', maxlength: '200' }) : null;
    const error = h('div', { class: 'form-error' });
    const ok = () => {
      const reason = input ? input.value.trim() : '';
      if (o.reason?.required !== false && input && !reason) {
        error.textContent = 'Please give a reason.';
        input.focus();
        return false;
      }
      result = { reason };
      return true;
    };
    const body = h('div', null,
      o.message ? h('div', { class: 'confirm-message' }, o.message) : null,
      input ? h('label', { class: 'field' }, h('span', null, o.reason?.label ?? 'Reason'), input) : null,
      error,
    );
    const m = openModal({
      title: o.title,
      body,
      actions: [
        { label: o.cancelLabel ?? 'Cancel', kind: 'secondary' },
        { label: o.confirmLabel ?? 'OK', kind: o.danger ? 'danger' : 'primary', onClick: ok },
      ],
      onClose: () => resolve(result),
    });
    input?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && ok()) m.close();
    });
  });
}

/**
 * Asks for one line of text. Resolves to the text, or null when cancelled.
 * @param {object} o
 * @param {string} o.title
 * @param {string} o.label
 * @param {string} [o.initial]
 * @param {string} [o.confirmLabel]
 * @param {boolean} [o.allowEmpty]
 * @returns {Promise<string | null>}
 */
export async function promptDialog(o) {
  const r = await confirmDialog({
    title: o.title,
    confirmLabel: o.confirmLabel ?? 'Save',
    reason: { label: o.label, initial: o.initial, required: !o.allowEmpty },
  });
  return r ? r.reason : null;
}

/**
 * Shows a message with a single OK button.
 * @param {string} title @param {Child} message
 * @returns {Promise<void>}
 */
export function alertDialog(title, message) {
  return new Promise((resolve) => {
    openModal({ title, body: h('div', { class: 'confirm-message' }, message), actions: [{ label: 'OK', kind: 'primary' }], onClose: () => resolve() });
  });
}
