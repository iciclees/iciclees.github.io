// @ts-check
/**
 * The repository: every read and write of app data goes through here.
 *
 * It extends EventTarget (the browser's built-in event emitter) and fires a "changed"
 * event after each write, so whichever screen is visible can re-render.
 */

import { req, withTransaction } from './idb.js';
import { STORES } from './db.js';
import { deriveEventState, validateEntry } from '../domain/reducer.js';
import { drawPrize } from '../domain/draw.js';
import { nameModeOf } from '../domain/eventSettings.js';
import { newId } from '../util/id.js';
import { cryptoRandom } from '../util/random.js';

/** @typedef {import('../domain/types.js').LogEntry} LogEntry */
/** @typedef {import('../domain/types.js').LogType} LogType */
/** @typedef {import('../domain/types.js').EventRecord} EventRecord */
/** @typedef {import('../domain/types.js').EventState} EventState */
/** @typedef {import('../domain/types.js').LineState} LineState */
/** @typedef {import('../domain/types.js').CatalogItem} CatalogItem */
/** @typedef {import('../domain/types.js').ImageRecord} ImageRecord */
/** @typedef {import('../domain/types.js').ThemeConfig} ThemeConfig */
/** @typedef {import('../domain/types.js').GlobalSettings} GlobalSettings */
/** @typedef {import('../util/random.js').Rng} Rng */
/** @typedef {import('./db.js').StoreName} StoreName */

/** @typedef {{ type: LogType, payload: any }} NewEntry */
/** @typedef {Partial<Pick<EventRecord, 'name' | 'themeId' | 'titleOverride' | 'subtitleOverride' | 'settings'>>} EventChanges */
/** @typedef {Record<StoreName, any[]>} Dump */

/** @type {GlobalSettings} */
export const DEFAULT_SETTINGS = {
  spinDurationMs: 5000,
  autoDismissSec: 0,
  soundOn: true,
  showRemaining: true,
};

/** An error whose message is meant to be shown to the user as-is. */
export class UserError extends Error {}

export class Repo extends EventTarget {
  /** @param {IDBDatabase} db */
  constructor(db) {
    super();
    this.db = db;
    /** @type {Map<string, string>} image id -> blob URL (images never change, so cache forever) */
    this.imageUrls = new Map();
  }

  /** @param {string} what which kind of data changed */
  _changed(what) {
    this.dispatchEvent(new CustomEvent('changed', { detail: what }));
  }

  /**
   * @template T
   * @param {string | string[]} stores
   * @param {IDBTransactionMode} mode
   * @param {(tx: IDBTransaction) => Promise<T> | T} fn
   */
  _tx(stores, mode, fn) {
    return withTransaction(this.db, stores, mode, fn);
  }

  /** @param {string} store @returns {Promise<any[]>} */
  _getAll(store) {
    return this._tx(store, 'readonly', (tx) => req(tx.objectStore(store).getAll()));
  }

  /** @param {string} store @param {string} id @returns {Promise<any>} */
  _get(store, id) {
    return this._tx(store, 'readonly', (tx) => req(tx.objectStore(store).get(id)));
  }

  /** @param {string} store @param {any} value @param {string} what */
  async _put(store, value, what) {
    await this._tx(store, 'readwrite', (tx) => req(tx.objectStore(store).put(value)));
    this._changed(what);
  }

  // ---------------------------------------------------------------- key/value

  /**
   * @template T
   * @param {string} key
   * @param {T} fallback
   * @returns {Promise<T>}
   */
  async getKV(key, fallback) {
    const rec = await this._get('kv', key);
    return rec ? rec.value : fallback;
  }

  /** @param {string} key @param {unknown} value */
  setKV(key, value) {
    return this._put('kv', { key, value }, 'kv');
  }

  /** @returns {Promise<GlobalSettings>} */
  async getSettings() {
    const stored = await this.getKV('settings', {});
    return { ...DEFAULT_SETTINGS, ...stored };
  }

  /** @param {Partial<GlobalSettings>} changes */
  async saveSettings(changes) {
    const current = await this.getSettings();
    await this.setKV('settings', { ...current, ...changes });
  }

  // ------------------------------------------------------------------- images

  /**
   * Stores an image (or a sound: any blob) and returns its new id.
   * @param {Blob} blob
   */
  async putImage(blob) {
    const id = newId('img');
    /** @type {ImageRecord} */
    const rec = { id, blob, mime: blob.type || 'application/octet-stream' };
    await this._put('images', rec, 'images');
    return id;
  }

  /** @param {string} id @returns {Promise<ImageRecord | undefined>} */
  getImage(id) {
    return this._get('images', id);
  }

  /**
   * A URL an <img src> can use for a stored image. Blob URLs (blob:...) point at data
   * held in memory by this page.
   * @param {string | null | undefined} id
   * @returns {Promise<string | null>}
   */
  async getImageUrl(id) {
    if (!id) return null;
    const cached = this.imageUrls.get(id);
    if (cached) return cached;
    const rec = await this.getImage(id);
    if (!rec) return null;
    const url = URL.createObjectURL(rec.blob);
    this.imageUrls.set(id, url);
    return url;
  }

  // ------------------------------------------------------------------ catalog

  /** @returns {Promise<CatalogItem[]>} */
  async listCatalog() {
    const items = await this._getAll('catalog');
    return items.sort((a, b) => a.name.localeCompare(b.name));
  }

  /** @param {Partial<CatalogItem> & { name: string }} item @returns {Promise<CatalogItem>} */
  async saveCatalogItem(item) {
    if (!item.name.trim()) throw new UserError('A prize needs a name.');
    /** @type {CatalogItem} */
    const rec = {
      id: item.id ?? newId('cat'),
      name: item.name.trim(),
      imageId: item.imageId ?? null,
      emoji: item.emoji ?? null,
      archived: item.archived ?? false,
    };
    await this._put('catalog', rec, 'catalog');
    return rec;
  }

  // ------------------------------------------------------------------- events

  /** @returns {Promise<EventRecord[]>} newest first */
  async listEvents() {
    const evs = await this._getAll('events');
    return evs.sort((a, b) => b.createdAt - a.createdAt);
  }

  /** @param {string} id @returns {Promise<EventRecord | undefined>} */
  getEvent(id) {
    return this._get('events', id);
  }

  /** @returns {Promise<EventRecord | null>} */
  async getActiveEvent() {
    const list = await this._tx('events', 'readonly', (tx) =>
      req(tx.objectStore('events').index('status').getAll('active')),
    );
    return list[0] ?? null;
  }

  /**
   * @param {{ name: string, themeId: string }} data
   * @returns {Promise<EventRecord>}
   */
  async createEvent(data) {
    if (!data.name.trim()) throw new UserError('The event needs a name.');
    const settings = await this.getSettings();
    /** @type {EventRecord} */
    const ev = {
      id: newId('ev'),
      name: data.name.trim(),
      themeId: data.themeId,
      status: 'setup',
      createdAt: Date.now(),
      settings: { showRemaining: settings.showRemaining, nameMode: 'optional' },
    };
    await this._put('events', ev, 'events');
    return ev;
  }

  /**
   * Changes event details. Each changed field is also written to the log as a
   * settings_changed entry, so the audit trail shows it.
   * @param {string} eventId
   * @param {EventChanges} changes
   */
  async updateEvent(eventId, changes) {
    const ev = await this.getEvent(eventId);
    if (!ev) throw new UserError('Event not found.');
    /** @type {NewEntry[]} */
    const entries = [];
    for (const [key, value] of Object.entries(changes)) {
      if (key === 'settings') {
        for (const [sk, sv] of Object.entries(/** @type {object} */ (value))) {
          if (/** @type {any} */ (ev.settings)[sk] !== sv) entries.push({ type: 'settings_changed', payload: { key: `settings.${sk}`, value: sv } });
        }
      } else if ((/** @type {any} */ (ev)[key] ?? '') !== (value ?? '')) {
        // `?? ''`: an override that was never set (undefined) and one saved blank ('')
        // both mean "use the theme's text", so going from one to the other is no change.
        entries.push({ type: 'settings_changed', payload: { key, value } });
      }
    }
    if (!entries.length) return;
    const patch = { ...changes, settings: { ...ev.settings, ...(changes.settings ?? {}) } };
    await this.appendEntries(eventId, entries, patch);
  }

  /**
   * Deletes an event that never started (a draft). Events that ran keep their history.
   * @param {string} eventId
   */
  async deleteDraftEvent(eventId) {
    await this._tx(['events', 'log'], 'readwrite', async (tx) => {
      const log = await this._readLog(tx, eventId);
      const st = deriveEventState(log);
      if (st.status !== 'setup' || st.everStarted) throw new UserError('Only events that never started can be deleted.');
      tx.objectStore('events').delete(eventId);
      for (const e of log) tx.objectStore('log').delete(e.id);
    });
    this._changed('events');
  }

  /**
   * Makes a new setup event with the same theme, options and prize lines (initial counts).
   * @param {string} eventId
   * @param {string} name
   * @returns {Promise<EventRecord>}
   */
  async duplicateEvent(eventId, name) {
    const src = await this.getEvent(eventId);
    if (!src) throw new UserError('Event not found.');
    const st = await this.getEventState(eventId);
    const catalog = new Map((await this.listCatalog()).map((c) => [c.id, c]));
    const ev = await this.createEvent({ name, themeId: src.themeId });
    /** @type {EventChanges} */
    const patch = { settings: { ...src.settings } };
    if (src.titleOverride) patch.titleOverride = src.titleOverride;
    if (src.subtitleOverride) patch.subtitleOverride = src.subtitleOverride;
    /** @type {NewEntry[]} */
    const entries = st.lines.map((l) => {
      const cat = l.catalogId ? catalog.get(l.catalogId) : undefined;
      const fresh = cat && !cat.archived;
      return {
        type: /** @type {const} */ ('prize_added'),
        payload: {
          lineId: newId('ln'),
          catalogId: l.catalogId,
          nameSnapshot: fresh ? cat.name : l.name,
          imageIdSnapshot: fresh ? cat.imageId : l.imageId,
          emojiSnapshot: fresh ? cat.emoji : l.emoji,
          count: l.initial,
          weight: l.weight,
        },
      };
    });
    await this.appendEntries(ev.id, entries, patch);
    return /** @type {EventRecord} */ (await this.getEvent(ev.id));
  }

  /**
   * Corrects a prize line's name and picture (a `prize_edited` log entry). With
   * `updateCatalog`, the catalog item the line was copied from gets the same values.
   * The log is written first; the catalog is a separate write, so if that one fails
   * only the catalog is left stale.
   * @param {string} eventId
   * @param {string} lineId
   * @param {{ name: string, imageId: string | null, emoji: string | null }} values
   * @param {{ updateCatalog?: boolean }} [opts]
   */
  async editPrizeLine(eventId, lineId, values, opts = {}) {
    const name = values.name.trim();
    const st = await this.getEventState(eventId);
    const line = st.lineById.get(lineId);
    if (!line) throw new UserError('Unknown prize line.');
    const changed = name !== line.name || values.imageId !== line.imageId || values.emoji !== line.emoji;
    if (changed) await this.append(eventId, 'prize_edited', { lineId, name, imageId: values.imageId, emoji: values.emoji });
    if (opts.updateCatalog && line.catalogId) {
      /** @type {CatalogItem | undefined} */
      const item = await this._get('catalog', line.catalogId);
      if (item) await this.saveCatalogItem({ ...item, name, imageId: values.imageId, emoji: values.emoji });
    }
  }

  // ---------------------------------------------------------------------- log

  /** @param {IDBTransaction} tx @param {string} eventId @returns {Promise<LogEntry[]>} */
  _readLog(tx, eventId) {
    const range = IDBKeyRange.bound([eventId, -Infinity], [eventId, Infinity]);
    return req(tx.objectStore('log').index('eventSeq').getAll(range));
  }

  /** @param {string} eventId @returns {Promise<LogEntry[]>} in seq order */
  getLog(eventId) {
    return this._tx('log', 'readonly', (tx) => this._readLog(tx, eventId));
  }

  /** @param {string} eventId @returns {Promise<EventState>} */
  async getEventState(eventId) {
    return deriveEventState(await this.getLog(eventId));
  }

  /**
   * Appends one entry to an event's log after checking the rules.
   * @param {string} eventId
   * @param {LogType} type
   * @param {any} payload
   * @returns {Promise<LogEntry>}
   */
  async append(eventId, type, payload) {
    const [entry] = await this.appendEntries(eventId, [{ type, payload }]);
    return entry;
  }

  /**
   * Appends several entries in ONE transaction: either all are written or none.
   * Also keeps the event record's `status` copy in step with the log.
   * @param {string} eventId
   * @param {NewEntry[]} items
   * @param {EventChanges} [eventPatch] changes to the event record, saved in the same transaction
   * @returns {Promise<LogEntry[]>}
   */
  async appendEntries(eventId, items, eventPatch) {
    const written = await this._tx(['events', 'log'], 'readwrite', async (tx) => {
      const events = tx.objectStore('events');
      /** @type {EventRecord | undefined} */
      const ev = await req(events.get(eventId));
      if (!ev) throw new UserError('Event not found.');
      const log = await this._readLog(tx, eventId);
      let st = deriveEventState(log);
      /** @type {LogEntry[]} */
      const out = [];
      for (const item of items) {
        const err = validateEntry(st, item.type, item.payload);
        if (err) throw new UserError(err);
        if (item.type === 'event_started' || item.type === 'event_reopened') {
          if (item.type === 'event_started' && st.totalRemaining <= 0) throw new UserError('Add at least one prize (with a count above 0) before starting.');
          const active = await req(events.index('status').getAll('active'));
          const other = active.find((e) => e.id !== eventId);
          if (other) throw new UserError(`"${other.name}" is already running. Close it first: only one event can run at a time.`);
        }
        /** @type {LogEntry} */
        const entry = { id: newId('log'), eventId, seq: st.lastSeq + 1, ts: Date.now(), type: item.type, payload: item.payload };
        tx.objectStore('log').add(entry);
        log.push(entry);
        out.push(entry);
        st = deriveEventState(log);
      }
      events.put({ ...ev, ...(eventPatch ?? {}), status: st.status });
      return out;
    });
    this._changed('log');
    return written;
  }

  /**
   * A real spin: checks stock, draws the prize and records it, all inside one
   * transaction, BEFORE any animation runs. Reloading mid-animation therefore can't
   * lose or duplicate an award.
   * @param {string} eventId
   * @param {string} playerName
   * @param {Rng} [rng]
   * @returns {Promise<{ entry: LogEntry, line: LineState, before: EventState }>}
   */
  async spin(eventId, playerName, rng = cryptoRandom) {
    const result = await this._tx(['events', 'log'], 'readwrite', async (tx) => {
      // The name rule lives here rather than in validateEntry: the mode can change
      // mid-event, and replaying the log must never reject an earlier nameless spin.
      /** @type {EventRecord | undefined} */
      const ev = await req(tx.objectStore('events').get(eventId));
      if (ev && nameModeOf(ev.settings) === 'required' && !playerName.trim()) throw new UserError('Please enter your name to spin.');
      const log = await this._readLog(tx, eventId);
      const before = deriveEventState(log);
      const drawn = drawPrize(before, rng);
      if (!drawn.ok) {
        const msg = { empty: 'All prizes have been claimed.', held: 'No prizes available right now.', 'not-active': 'The event is not running.', ok: '' };
        throw new UserError(msg[drawn.reason]);
      }
      const payload = { spinId: newId('spin'), lineId: drawn.line.lineId, playerName: playerName.trim() || undefined };
      const err = validateEntry(before, 'spin', payload);
      if (err) throw new UserError(err);
      /** @type {LogEntry} */
      const entry = { id: newId('log'), eventId, seq: before.lastSeq + 1, ts: Date.now(), type: 'spin', payload };
      await req(tx.objectStore('log').add(entry));
      return { entry, line: drawn.line, before };
    });
    this._changed('log');
    return result;
  }

  // ------------------------------------------------------------------- themes

  /** @returns {Promise<ThemeConfig[]>} */
  async listCustomThemes() {
    const list = await this._getAll('themes');
    return list.sort((a, b) => a.name.localeCompare(b.name));
  }

  /** @param {string} id @returns {Promise<ThemeConfig | undefined>} */
  getCustomTheme(id) {
    return this._get('themes', id);
  }

  /** @param {ThemeConfig} theme */
  saveTheme(theme) {
    if (theme.builtIn) throw new UserError('Built-in themes are read-only. Duplicate it first.');
    return this._put('themes', theme, 'themes');
  }

  /** @param {string} id */
  async deleteTheme(id) {
    await this._tx('themes', 'readwrite', (tx) => req(tx.objectStore('themes').delete(id)));
    this._changed('themes');
  }

  // ---------------------------------------------------------- backup / reset

  /** Reads every store in one consistent snapshot. @returns {Promise<Dump>} */
  dumpAll() {
    return this._tx([...STORES], 'readonly', async (tx) => {
      /** @type {any} */
      const out = {};
      for (const s of STORES) out[s] = await req(tx.objectStore(s).getAll());
      return /** @type {Dump} */ (out);
    });
  }

  /**
   * Replaces ALL data with `dump`, in one transaction.
   * @param {Partial<Dump>} dump
   */
  async replaceAll(dump) {
    await this._tx([...STORES], 'readwrite', (tx) => {
      for (const s of STORES) {
        const store = tx.objectStore(s);
        store.clear();
        for (const rec of dump[s] ?? []) store.put(rec);
      }
    });
    this._forgetImageUrls();
    this._changed('all');
  }

  /** Deletes everything (factory reset). */
  async factoryReset() {
    await this.replaceAll({});
  }

  _forgetImageUrls() {
    for (const url of this.imageUrls.values()) URL.revokeObjectURL(url);
    this.imageUrls.clear();
  }
}
