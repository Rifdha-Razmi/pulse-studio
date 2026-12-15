// @ts-check
/**
 * Main-thread side of audio storage. Heavy work (hashing, writing, peaks, BPM)
 * goes to decode.worker.js; the worker is terminated after 60 s idle and
 * recreated on demand.
 */
import { StorageQuotaError, StorageError } from '../util/errors.js';

const IDLE_MS = 60_000;

class WorkerClient {
  constructor() {
    /** @type {Worker | null} */
    this.worker = null;
    this.seq = 0;
    /** @type {Map<number, { resolve: (v: any) => void, reject: (e: any) => void }>} */
    this.pending = new Map();
    this.idleTimer = 0;
  }

  ensure() {
    if (this.worker) return this.worker;
    const w = new Worker(new URL('../workers/decode.worker.js', import.meta.url), { type: 'module' });
    w.onmessage = (e) => {
      const msg = e.data;
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      if (msg.type === 'ERROR') {
        p.reject(msg.name === 'StorageQuotaError' ? new StorageQuotaError() : new StorageError(msg.message));
      } else p.resolve(msg);
      this.scheduleIdle();
    };
    w.onerror = (e) => {
      for (const p of this.pending.values()) p.reject(new StorageError(e.message || 'Worker failed'));
      this.pending.clear();
      this.terminate();
    };
    this.worker = w;
    return w;
  }

  scheduleIdle() {
    clearTimeout(this.idleTimer);
    if (this.pending.size) return;
    this.idleTimer = window.setTimeout(() => this.terminate(), IDLE_MS);
  }

  terminate() {
    clearTimeout(this.idleTimer);
    this.worker?.terminate();
    this.worker = null;
  }

  /** @param {any} msg @param {Transferable[]} [transfer] */
  call(msg, transfer = []) {
    const w = this.ensure();
    clearTimeout(this.idleTimer);
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      w.postMessage({ ...msg, id }, transfer);
    });
  }
}

const client = new WorkerClient();
export const opfsSupported = () => !!navigator.storage?.getDirectory;

/** Hash the file and copy it into OPFS (in the worker). @param {File} file */
export const storeFile = (file) =>
  /** @type {Promise<{ hash: string, existed: boolean }>} */ (client.call({ type: 'STORE', file }));

/**
 * Compute peaks + BPM in the worker. Channel copies are transferred (zero-copy).
 * @param {AudioBuffer} buffer @param {string} hash
 */
export function analyse(buffer, hash) {
  const channels = [];
  for (let c = 0; c < Math.min(2, buffer.numberOfChannels); c++) {
    const copy = new Float32Array(buffer.length);
    buffer.copyFromChannel(copy, c);
    channels.push(copy);
  }
  return /** @type {Promise<{ peaks: Float32Array, bucketsPerSec: number, bpm: number | null }>} */ (
    client.call({ type: 'ANALYSE', hash, channels, sampleRate: buffer.sampleRate }, channels.map((c) => c.buffer))
  );
}

/** Cached peaks for a hash, or null. @param {string} hash */
export async function cachedPeaks(hash) {
  const res = await client.call({ type: 'PEAKS_GET', hash });
  return res.peaks ? res : null;
}

/** @param {string} hash */
export const deleteAudio = (hash) => client.call({ type: 'DELETE', hash });

/** Read a stored audio file. @param {string} hash @returns {Promise<File | null>} */
export async function readAudio(hash) {
  try {
    const root = await navigator.storage.getDirectory();
    const h = await root.getFileHandle(`audio-${hash}`);
    return await h.getFile();
  } catch {
    return null;
  }
}

/** All stored audio hashes. */
export async function listAudio() {
  const out = [];
  try {
    const root = /** @type {any} */ (await navigator.storage.getDirectory());
    for await (const name of root.keys()) {
      if (name.startsWith('audio-')) out.push(name.slice(6));
    }
  } catch {
    /* OPFS unavailable */
  }
  return out;
}

/** Remove every OPFS entry (used by "Clear all local data"). */
export async function clearAll() {
  client.terminate();
  try {
    const root = /** @type {any} */ (await navigator.storage.getDirectory());
    const names = [];
    for await (const name of root.keys()) names.push(name);
    for (const n of names) await root.removeEntry(n, { recursive: true });
  } catch {
    /* nothing to clear */
  }
}
