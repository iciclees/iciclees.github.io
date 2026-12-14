// @ts-check
/**
 * A tiny promise wrapper around IndexedDB.
 *
 * IndexedDB is the browser's built-in database: a set of "object stores" (think tables
 * of JS objects keyed by a property), with indexes and transactions. Its native API
 * uses callbacks (onsuccess/onerror); these helpers turn it into async/await.
 *
 * One rule to know: a transaction commits automatically as soon as it has no pending
 * requests. So inside `withTransaction` only await IndexedDB requests (via `req`),
 * never timers, fetches or other slow promises, or the transaction will have closed.
 */

/**
 * Turns an IDBRequest into a promise of its result.
 * @template T
 * @param {IDBRequest<T>} request
 * @returns {Promise<T>}
 */
export function req(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Opens (and if needed creates or upgrades) a database.
 * @param {string} name
 * @param {number} version
 * @param {(db: IDBDatabase, oldVersion: number, tx: IDBTransaction) => void} upgrade
 *   called when the stored version is older than `version` (like a schema migration)
 * @returns {Promise<IDBDatabase>}
 */
export function openDatabase(name, version, upgrade) {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(name, version);
    r.onupgradeneeded = (ev) => {
      upgrade(r.result, ev.oldVersion, /** @type {IDBTransaction} */ (r.transaction));
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.onblocked = () => reject(new Error('The database is open in another tab with an older version. Close other tabs and reload.'));
  });
}

/**
 * Deletes a whole database (used by tests).
 * @param {string} name
 * @returns {Promise<void>}
 */
export function deleteDatabase(name) {
  return new Promise((resolve, reject) => {
    const r = indexedDB.deleteDatabase(name);
    r.onsuccess = () => resolve();
    r.onerror = () => reject(r.error);
    r.onblocked = () => resolve();
  });
}

/**
 * Runs `fn` inside one transaction and resolves with its return value once the
 * transaction has committed. If `fn` throws, the transaction is aborted and nothing
 * it wrote is kept: all-or-nothing, like a SQL transaction.
 * @template T
 * @param {IDBDatabase} db
 * @param {string | string[]} storeNames
 * @param {IDBTransactionMode} mode 'readonly' or 'readwrite'
 * @param {(tx: IDBTransaction) => Promise<T> | T} fn
 * @returns {Promise<T>}
 */
export function withTransaction(db, storeNames, mode, fn) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeNames, mode);
    /** @type {T} */
    let result;
    let failed = false;
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => {
      if (!failed) reject(tx.error);
    };
    tx.onabort = () => {
      if (!failed) reject(tx.error ?? new Error('Transaction aborted'));
    };
    Promise.resolve()
      .then(() => fn(tx))
      .then(
        (value) => {
          result = value;
        },
        (err) => {
          failed = true;
          try {
            tx.abort();
          } catch {
            /* already finished */
          }
          reject(err);
        },
      );
  });
}
