// @ts-check
/**
 * Readers for per-event settings that have changed shape over time.
 *
 * Event records are stored as plain objects in IndexedDB (and in backup files), so a
 * record saved by an older version of the app keeps its old fields. Rather than
 * rewriting stored records, readers go through these helpers, which understand both
 * the old and the new shape.
 */

/** @typedef {import('./types.js').EventSettings} EventSettings */
/** @typedef {import('./types.js').NameMode} NameMode */

/** The choices for the name box, in the order the admin screen lists them. */
export const NAME_MODES = /** @type {const} */ ([
  ['off', 'Don’t ask'],
  ['optional', 'Optional'],
  ['required', 'Required'],
]);

/**
 * How an event asks for the player's name. Events saved before `nameMode` existed
 * only have the `showNameField` checkbox: off meant no box, on (or missing) meant an
 * optional box.
 * @param {EventSettings} settings
 * @returns {NameMode}
 */
export function nameModeOf(settings) {
  return settings.nameMode ?? (settings.showNameField === false ? 'off' : 'optional');
}
