// @ts-check
/**
 * Backup files and theme files.
 *
 * A backup is one JSON file holding every object store. Images (Blobs) can't go into
 * JSON directly, so they are written as base64 text and turned back into Blobs on import.
 */

import { STORES } from '../data/db.js';
import { blobToBase64, base64ToBlob } from '../util/image.js';
import { newId } from '../util/id.js';

/** @typedef {import('../data/repo.js').Repo} Repo */
/** @typedef {import('../data/repo.js').Dump} Dump */
/** @typedef {import('./types.js').ThemeConfig} ThemeConfig */
/** @typedef {import('./types.js').ImageRecord} ImageRecord */

export const BACKUP_KIND = 'spin-and-win-backup';
export const THEME_KIND = 'spin-and-win-theme';
export const BACKUP_FORMAT = 1;

/** @typedef {{ id: string, mime: string, data: string }} EncodedImage */

/** @param {ImageRecord} rec @returns {Promise<EncodedImage>} */
async function encodeImage(rec) {
  return { id: rec.id, mime: rec.mime, data: await blobToBase64(rec.blob) };
}

/** @param {EncodedImage} enc @returns {ImageRecord} */
function decodeImage(enc) {
  return { id: enc.id, mime: enc.mime, blob: base64ToBlob(enc.data, enc.mime) };
}

/**
 * Builds the backup object (call JSON.stringify on it to save).
 * @param {Repo} repo
 */
export async function exportBackup(repo) {
  const dump = await repo.dumpAll();
  /** @type {Record<string, any[]>} */
  const stores = {};
  for (const s of STORES) {
    stores[s] = s === 'images' ? await Promise.all(dump.images.map(encodeImage)) : dump[s];
  }
  return { kind: BACKUP_KIND, format: BACKUP_FORMAT, exportedAt: new Date().toISOString(), stores };
}

/**
 * Checks a parsed backup file. Returns an error message, or null if it looks right.
 * @param {any} data
 */
export function validateBackup(data) {
  if (!data || typeof data !== 'object') return 'This is not a backup file.';
  if (data.kind !== BACKUP_KIND) return 'This is not a Spin & Win backup file.';
  if (data.format > BACKUP_FORMAT) return 'This backup was made by a newer version of the app.';
  for (const s of STORES) {
    if (!Array.isArray(data.stores?.[s])) return `The backup is missing "${s}".`;
  }
  return null;
}

/**
 * Replaces all data with the backup's contents.
 * @param {Repo} repo
 * @param {any} data parsed JSON
 */
export async function importBackup(repo, data) {
  const err = validateBackup(data);
  if (err) throw new Error(err);
  /** @type {Dump} */
  const dump = /** @type {any} */ ({});
  for (const s of STORES) {
    dump[s] = s === 'images' ? data.stores.images.map(decodeImage) : data.stores[s];
  }
  await repo.replaceAll(dump);
}

/** Short summary of a backup, for the import confirmation. @param {any} data */
export function describeBackup(data) {
  const n = (/** @type {string} */ s) => data.stores[s].length;
  return `${n('events')} events, ${n('catalog')} catalog prizes, ${n('themes')} custom themes, ${n('images')} images, made ${new Date(data.exportedAt).toLocaleString()}`;
}

// ---------------------------------------------------------------------- themes

/** Image and sound ids a theme refers to. @param {ThemeConfig} t */
function themeAssetIds(t) {
  return [t.backgroundImageId, t.logoImageId, t.customWinSoundId].filter((x) => !!x);
}

/**
 * A theme as a standalone JSON object, with its images and sound embedded.
 * @param {Repo} repo
 * @param {ThemeConfig} theme
 */
export async function exportTheme(repo, theme) {
  /** @type {EncodedImage[]} */
  const images = [];
  for (const id of themeAssetIds(theme)) {
    const rec = await repo.getImage(/** @type {string} */ (id));
    if (rec) images.push(await encodeImage(rec));
  }
  const { builtIn, ...plain } = theme;
  return { kind: THEME_KIND, format: BACKUP_FORMAT, theme: plain, images };
}

/**
 * Imports a theme file as a NEW custom theme (new id, so it never overwrites one).
 * @param {Repo} repo
 * @param {any} data parsed JSON
 * @returns {Promise<ThemeConfig>}
 */
export async function importTheme(repo, data) {
  if (!data || data.kind !== THEME_KIND || !data.theme?.colors) throw new Error('This is not a Spin & Win theme file.');
  /** @type {Map<string, string>} old image id -> new image id */
  const idMap = new Map();
  for (const enc of data.images ?? []) {
    idMap.set(enc.id, await repo.putImage(decodeImage(enc).blob));
  }
  /** @param {string | null | undefined} id */
  const remap = (id) => (id ? idMap.get(id) ?? null : null);
  /** @type {ThemeConfig} */
  const theme = {
    ...data.theme,
    id: newId('th'),
    builtIn: false,
    backgroundImageId: remap(data.theme.backgroundImageId),
    logoImageId: remap(data.theme.logoImageId),
    customWinSoundId: remap(data.theme.customWinSoundId),
  };
  await repo.saveTheme(theme);
  return theme;
}
