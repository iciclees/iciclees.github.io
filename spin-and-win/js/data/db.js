// @ts-check
/**
 * The database schema: object store names, keys and indexes.
 *
 * Data in IndexedDB belongs to the page's "origin" (scheme + host + port), so
 * http://localhost:8000 and https://example.netlify.app each have their own copy.
 * Use backup export/import to move data between them.
 */

import { openDatabase } from './idb.js';

export const DB_NAME = 'spin-and-win';
export const DB_VERSION = 1;

/** Every object store, in the order backups list them. */
export const STORES = /** @type {const} */ (['catalog', 'images', 'events', 'log', 'themes', 'kv']);
/** @typedef {typeof STORES[number]} StoreName */

/**
 * Migration function: runs when the database is first created, or when DB_VERSION is
 * raised. Add an `if (oldVersion < 2) { ... }` block for each future schema change.
 * @param {IDBDatabase} db
 * @param {number} oldVersion 0 when the database is brand new
 */
function upgrade(db, oldVersion) {
  if (oldVersion < 1) {
    db.createObjectStore('catalog', { keyPath: 'id' });
    db.createObjectStore('images', { keyPath: 'id' });
    const events = db.createObjectStore('events', { keyPath: 'id' });
    events.createIndex('status', 'status');
    const log = db.createObjectStore('log', { keyPath: 'id' });
    log.createIndex('eventSeq', ['eventId', 'seq'], { unique: true });
    db.createObjectStore('themes', { keyPath: 'id' });
    db.createObjectStore('kv', { keyPath: 'key' });
  }
}

/**
 * @param {string} [name] another name gives a separate database (tests use a throwaway one)
 */
export function openAppDb(name = DB_NAME) {
  return openDatabase(name, DB_VERSION, upgrade);
}
