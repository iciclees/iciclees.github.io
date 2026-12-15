// @ts-check
/**
 * Shared record shapes, written once as JSDoc typedefs.
 *
 * This file exports nothing at runtime. Other files pull the types in with
 * `@typedef {import('./types.js').EventRecord} EventRecord` (VS Code understands this;
 * the browser ignores comments).
 */

// ---------------------------------------------------------------------------
// The append-only log
// ---------------------------------------------------------------------------

/**
 * @typedef {'setup' | 'active' | 'closed'} EventStatus
 */

/**
 * @typedef {object} PrizeAddedPayload
 * @property {string} lineId          id of the new prize line (unique within the event)
 * @property {string | null} catalogId catalog item it was copied from (may be null)
 * @property {string} nameSnapshot     name at the time it was added
 * @property {string | null} imageIdSnapshot
 * @property {string | null} emojiSnapshot
 * @property {number} count            initial stock
 * @property {number} weight           0 = held back
 */

/**
 * Map of entry type -> payload shape. Used to type `LogEntry`.
 * @typedef {object} PayloadMap
 * @property {PrizeAddedPayload} prize_added
 * @property {{ lineId: string }} prize_removed
 * @property {{ lineId: string, name: string, imageId: string | null, emoji: string | null }} prize_edited
 * @property {{ lineId: string, delta: number, reason: string }} stock_adjusted
 * @property {{ lineId: string, weight: number }} weight_changed
 * @property {{}} event_started
 * @property {{}} event_closed
 * @property {{}} event_reopened
 * @property {{ spinId: string, lineId: string, playerName?: string }} spin
 * @property {{ spinId: string, reason: string }} spin_voided
 * @property {{ spinId: string, playerName: string }} spin_name_edited
 * @property {{ key: string, value: unknown }} settings_changed
 */

/** @typedef {keyof PayloadMap} LogType */

/**
 * One entry in an event's log. Never changed or deleted once written.
 * @typedef {object} LogEntry
 * @property {string} id
 * @property {string} eventId
 * @property {number} seq      1, 2, 3, ... within the event
 * @property {number} ts       time written (ms since 1970, like C#'s DateTimeOffset.ToUnixTimeMilliseconds)
 * @property {LogType} type
 * @property {any} payload     shape depends on `type`, see PayloadMap
 */

// ---------------------------------------------------------------------------
// State worked out from the log (see reducer.js)
// ---------------------------------------------------------------------------

/**
 * @typedef {object} LineState
 * @property {string} lineId
 * @property {string | null} catalogId
 * @property {string} name
 * @property {string | null} imageId
 * @property {string | null} emoji
 * @property {number} initial      stock when the event started (count added + any changes during setup)
 * @property {number} adjustments  sum of stock_adjusted deltas after the start
 * @property {number} awarded      non-voided spins
 * @property {number} remaining    initial + adjustments - awarded
 * @property {number} weight
 * @property {number} oddsPct      chance (0..100) the next spin lands here
 * @property {number} order        position in the setup list
 */

/**
 * @typedef {object} SpinState
 * @property {string} spinId
 * @property {string} lineId
 * @property {string} prizeName
 * @property {string} playerName     '' when no name was given
 * @property {number} ts
 * @property {number} seq
 * @property {boolean} voided
 * @property {string} voidReason
 */

/**
 * @typedef {object} EventState
 * @property {EventStatus} status
 * @property {boolean} everStarted
 * @property {LineState[]} lines          prize lines in setup order (removed lines left out)
 * @property {Map<string, LineState>} lineById
 * @property {SpinState[]} spins           in time order, voided ones included
 * @property {Record<string, unknown>} settings  last value of each settings_changed key
 * @property {number} totalRemaining
 * @property {number} totalAvailableWeight  Σ remaining × weight
 * @property {number} lastSeq
 * @property {string[]} rejected            descriptions of invalid entries that were skipped
 */

// ---------------------------------------------------------------------------
// Stored records (IndexedDB object stores, see data/db.js)
// ---------------------------------------------------------------------------

/**
 * @typedef {object} CatalogItem
 * @property {string} id
 * @property {string} name
 * @property {string | null} imageId
 * @property {string | null} emoji
 * @property {boolean} archived
 */

/**
 * @typedef {object} ImageRecord
 * @property {string} id
 * @property {Blob} blob
 * @property {string} mime
 */

/**
 * Whether players are asked for their name: no name box, an optional one, or a
 * required one (SPIN refuses until a name is typed).
 * @typedef {'off' | 'optional' | 'required'} NameMode
 */

/**
 * Per-event options shown to players.
 * @typedef {object} EventSettings
 * @property {boolean} [showRemaining]   show the "prizes remaining" panel
 * @property {NameMode} [nameMode]       the name box; read it through nameModeOf()
 * @property {boolean} [showNameField]   legacy (before nameMode): false meant no name box
 */

/**
 * @typedef {object} EventRecord
 * @property {string} id
 * @property {string} name
 * @property {string} themeId
 * @property {string} [titleOverride]
 * @property {string} [subtitleOverride]
 * @property {EventStatus} status   copy of the status in the log, kept for quick lookups
 * @property {number} createdAt
 * @property {EventSettings} settings
 */

/**
 * @typedef {object} GlobalSettings
 * @property {number} spinDurationMs
 * @property {number} autoDismissSec   0 = never
 * @property {boolean} soundOn
 * @property {boolean} showRemaining   default for new events
 */

// ---------------------------------------------------------------------------
// Themes (see theme/presets.js)
// ---------------------------------------------------------------------------

/** @typedef {'none' | 'snow' | 'leaves' | 'bats' | 'hearts' | 'eggs' | 'sparkles'} EffectName */
/** @typedef {'classic' | 'chimes' | 'spooky' | 'none'} SoundPreset */

/**
 * @typedef {object} ThemeColors
 * @property {string} background
 * @property {string} surface
 * @property {string} primary
 * @property {string} accent
 * @property {string} text
 * @property {string} reelBg
 * @property {string} reelText
 * @property {string} reelFrame
 * @property {string} button
 * @property {string} buttonText
 */

/**
 * @typedef {object} ThemeConfig
 * @property {string} id
 * @property {string} name
 * @property {boolean} [builtIn]          true for the presets in code (read-only)
 * @property {ThemeColors} colors
 * @property {{ display: string, body: string }} fonts   ids from FONT_CHOICES
 * @property {string | null} backgroundImageId
 * @property {string | null} logoImageId
 * @property {string} title
 * @property {string} subtitle
 * @property {EffectName} effect
 * @property {string[]} confettiColors
 * @property {SoundPreset} sound
 * @property {string | null} customWinSoundId  an audio blob in the images store
 */

export {};
