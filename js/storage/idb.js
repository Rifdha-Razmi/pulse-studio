// @ts-check
/** Tiny promise wrapper around IndexedDB (no library). Schema migrations run in onupgradeneeded. */
import { StorageQuotaError, StorageError, isQuotaError } from '../util/errors.js';

export const DB_NAME = 'pulse-studio';
export const DB_VERSION = 1;

/** Ordered migrations: index i upgrades from version i to i+1. */
const MIGRATIONS = [
  /** @param {IDBDatabase} db */
  (db) => {
    const presets = db.createObjectStore('presets', { keyPath: 'id' });
    presets.createIndex('name', 'name');
    presets.createIndex('updatedAt', 'updatedAt');
    const sessions = db.createObjectStore('sessions', { keyPath: 'id' });
    sessions.createIndex('updatedAt', 'updatedAt');
    db.createObjectStore('settings', { keyPath: 'key' });
  },
];

/** @type {Promise<IDBDatabase> | null} */
let dbPromise = null;

/** @param {IDBRequest | IDBTransaction} req @returns {Promise<any>} */
function done(req) {
  return new Promise((resolve, reject) => {
    if ('oncomplete' in req) {
      req.oncomplete = () => resolve(undefined);
      req.onabort = req.onerror = () => reject(wrapError(req.error));
    } else {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(wrapError(req.error));
    }
  });
}

/** @param {unknown} err */
function wrapError(err) {
  if (isQuotaError(err)) return new StorageQuotaError();
  return new StorageError(err instanceof Error ? err.message : String(err));
}

export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      for (let v = e.oldVersion; v < DB_VERSION; v++) MIGRATIONS[v](req.result);
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => reject(wrapError(req.error));
    req.onblocked = () => reject(new StorageError('Database upgrade blocked by another tab.'));
  });
  return dbPromise;
}

/** @param {string} store @param {IDBTransactionMode} mode */
async function tx(store, mode) {
  const db = await openDB();
  return db.transaction(store, mode).objectStore(store);
}

/** @param {string} store @param {IDBValidKey} key */
export const get = async (store, key) => done((await tx(store, 'readonly')).get(key));

/** @param {string} store @param {any} value */
export async function put(store, value) {
  const os = await tx(store, 'readwrite');
  os.put(value);
  await done(os.transaction);
  return value;
}

/** @param {string} store @param {IDBValidKey} key */
export async function del(store, key) {
  const os = await tx(store, 'readwrite');
  os.delete(key);
  await done(os.transaction);
}

/**
 * All values, optionally ordered by an index (newest first with direction "prev").
 * @param {string} store @param {string} [index] @param {IDBCursorDirection} [direction]
 * @returns {Promise<any[]>}
 */
export async function all(store, index, direction = 'next') {
  const os = await tx(store, 'readonly');
  const src = index ? os.index(index) : os;
  return new Promise((resolve, reject) => {
    const out = [];
    const req = src.openCursor(null, direction);
    req.onsuccess = () => {
      const c = req.result;
      if (!c) return resolve(out);
      out.push(c.value);
      c.continue();
    };
    req.onerror = () => reject(wrapError(req.error));
  });
}

/** Delete the whole database (used by "Clear all local data"). */
export async function deleteDatabase() {
  if (dbPromise) (await dbPromise).close();
  dbPromise = null;
  await done(indexedDB.deleteDatabase(DB_NAME));
}
