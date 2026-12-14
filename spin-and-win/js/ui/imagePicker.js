// @ts-check
import { h, prizeVisual, replaceChildren } from './dom.js';
import { resizeImage } from '../util/image.js';
import { toast } from './toast.js';

/** @typedef {import('../data/repo.js').Repo} Repo */

export const QUICK_EMOJI = ['🍫', '🍬', '🍭', '🍪', '🧁', '🍩', '🎁', '🧸', '🍾', '🥤', '☕', '🎟️', '🌟', '🎃', '🎄', '🐰', '🥚', '❤️'];

/**
 * Pictures shipped with the app, for prizes no emoji shows well. Picking one stores a copy
 * in the database like an uploaded photo, so backups and every prize display just work.
 * Each file must also be listed in sw.js APP_FILES so it can be picked offline.
 */
export const BUILT_IN_PICTURES = [{ src: './icon/prizes/chocolate-box.svg', label: 'Box of chocolates' }];

/**
 * Loads a built-in picture. fetch() resolves the relative URL against the page, just as
 * <img src> does; offline, the service worker answers it from its cache.
 * @param {string} src
 * @returns {Promise<Blob>}
 */
async function fetchPicture(src) {
  const res = await fetch(src).catch(() => null);
  if (!res || !res.ok) throw new Error('That picture could not be loaded.');
  const blob = await res.blob();
  // An <img> only draws SVG from a blob: URL when the blob is typed as SVG, and a server
  // that sends no Content-Type leaves it untyped.
  return blob.type ? blob : new Blob([blob], { type: 'image/svg+xml' });
}

/**
 * Lets the user give a prize (or theme) a picture: upload / take a photo, pick an emoji,
 * or pick one of the BUILT_IN_PICTURES.
 * On an iPad, `<input type="file" accept="image/*">` offers "Take Photo" directly.
 * Uploaded images are shrunk on the device and stored straight away.
 * @param {Repo} repo
 * @param {object} o
 * @param {string | null} [o.imageId]
 * @param {string | null} [o.emoji]
 * @param {boolean} [o.allowEmoji]   default true
 * @param {number} [o.maxSize]       longest side in px (default 512)
 * @param {() => void} [o.onChange]
 */
export function imagePicker(repo, o) {
  let imageId = o.imageId ?? null;
  const allowEmoji = o.allowEmoji ?? true;
  /** @type {Promise<void>} */
  let pending = Promise.resolve();

  const preview = h('div', { class: 'picker-preview' });
  const emojiInput = h('input', { type: 'text', class: 'emoji-input', value: o.emoji ?? '', maxlength: '8', placeholder: '🎁', 'aria-label': 'emoji' });
  const fileInput = h('input', { type: 'file', accept: 'image/*', hidden: true });
  const removeBtn = h('button', { type: 'button', class: 'secondary small' }, 'Remove photo');

  const refresh = async () => {
    const url = await repo.getImageUrl(imageId);
    replaceChildren(preview, url || allowEmoji ? prizeVisual(url, emojiInput.value.trim() || null) : h('span', { class: 'muted' }, 'None'));
    removeBtn.hidden = !imageId;
  };

  /** Stores the blob `makeBlob` produces as the picture; failures become a toast.
   * @param {() => Promise<Blob>} makeBlob */
  const storePicture = (makeBlob) => {
    pending = (async () => {
      try {
        preview.classList.add('busy');
        imageId = await repo.putImage(await makeBlob());
        await refresh();
        o.onChange?.();
      } catch (err) {
        toast(err instanceof Error ? err.message : String(err), 'error');
      } finally {
        preview.classList.remove('busy');
      }
    })();
  };

  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (file) storePicture(() => resizeImage(file, o.maxSize ?? 512));
  });
  removeBtn.addEventListener('click', () => {
    imageId = null;
    refresh();
    o.onChange?.();
  });
  emojiInput.addEventListener('input', () => {
    refresh();
    o.onChange?.();
  });

  const el = h('div', { class: 'image-picker' },
    preview,
    h('div', { class: 'picker-controls' },
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'secondary small', onclick: () => fileInput.click() }, '📷 Photo…'),
        removeBtn,
        fileInput,
      ),
      allowEmoji
        ? h('div', { class: 'row emoji-row' },
            h('span', { class: 'muted small' }, 'or emoji:'),
            emojiInput,
            h('div', { class: 'quick-emoji' }, QUICK_EMOJI.map((e) =>
              h('button', { type: 'button', class: 'emoji-btn', onclick: () => { emojiInput.value = e; refresh(); o.onChange?.(); } }, e))),
          )
        : null,
      allowEmoji
        ? h('div', { class: 'row builtin-row' },
            h('span', { class: 'muted small' }, 'or built-in:'),
            BUILT_IN_PICTURES.map((p) =>
              h('button', { type: 'button', class: 'emoji-btn builtin-btn', title: p.label, 'aria-label': p.label, onclick: () => storePicture(() => fetchPicture(p.src)) },
                h('img', { src: p.src, alt: '', draggable: 'false' }))),
          )
        : null,
    ),
  );
  refresh();

  return {
    el,
    /** Waits for any upload still in progress, then returns the choice. */
    async value() {
      await pending;
      return { imageId, emoji: allowEmoji ? emojiInput.value.trim() || null : null };
    },
  };
}
