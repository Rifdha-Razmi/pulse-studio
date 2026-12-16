// @ts-check
/**
 * Background worker: hashes and stores audio in OPFS (sync access handles),
 * computes waveform peaks and BPM from decoded channel data, caches peaks.
 *
 * Protocol (every message carries an id):
 *   → { type: "STORE", id, file }                 ← { type: "STORED", id, hash, existed }
 *   → { type: "ANALYSE", id, hash, channels, sampleRate }  ← { type: "ANALYSED", id, peaks, bucketsPerSec, bpm }
 *   → { type: "PEAKS_GET", id, hash }             ← { type: "PEAKS", id, peaks|null, bucketsPerSec, bpm }
 *   → { type: "DELETE", id, hash }                ← { type: "DELETED", id }
 *   errors                                        ← { type: "ERROR", id, name, message }
 * ArrayBuffers are always transferred, never copied.
 */
import { estimateBpm } from '../audio/bpm.js';

const BUCKETS_PER_SEC = 150;
const PEAK_MAGIC = 0x50534b31; // "PSK1"

/** @param {string} name */
async function fileHandle(name, create = false) {
  const root = await navigator.storage.getDirectory();
  return root.getFileHandle(name, { create });
}

/** @param {string} name */
async function exists(name) {
  try {
    await fileHandle(name);
    return true;
  } catch {
    return false;
  }
}

/** @param {string} name @param {ArrayBuffer | ArrayBufferView} data */
async function writeFile(name, data) {
  const handle = await fileHandle(name, true);
  /** @type {any} */
  const h = handle;
  if (typeof h.createSyncAccessHandle === 'function') {
    const access = await h.createSyncAccessHandle();
    try {
      access.truncate(0);
      access.write(data, { at: 0 });
      access.flush();
    } finally {
      access.close();
    }
  } else {
    const w = await h.createWritable();
    await w.write(data);
    await w.close();
  }
}

/** @param {string} name */
async function removeFile(name) {
  const root = await navigator.storage.getDirectory();
  try {
    await root.removeEntry(name);
  } catch {
    /* not there */
  }
}

/** @param {ArrayBuffer} buf */
async function sha256(buf) {
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Min/max per bucket, interleaved [min0, max0, min1, max1, ...].
 * @param {Float32Array} mono @param {number} sampleRate
 */
function computePeaks(mono, sampleRate) {
  const size = Math.max(1, Math.round(sampleRate / BUCKETS_PER_SEC));
  const n = Math.ceil(mono.length / size);
  const out = new Float32Array(n * 2);
  for (let b = 0; b < n; b++) {
    let lo = 1;
    let hi = -1;
    const end = Math.min(mono.length, (b + 1) * size);
    for (let i = b * size; i < end; i++) {
      const v = mono[i];
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    out[b * 2] = lo;
    out[b * 2 + 1] = hi;
  }
  return { peaks: out, bucketsPerSec: sampleRate / size };
}

/** @param {Float32Array[]} channels */
function mixdown(channels) {
  if (channels.length === 1) return channels[0];
  const len = channels[0].length;
  const out = new Float32Array(len);
  const k = 1 / channels.length;
  for (const ch of channels) for (let i = 0; i < len; i++) out[i] += ch[i] * k;
  return out;
}

/** @param {any} msg */
async function handle(msg) {
  switch (msg.type) {
    case 'STORE': {
      const buf = await msg.file.arrayBuffer();
      const hash = await sha256(buf);
      const name = `audio-${hash}`;
      const existed = await exists(name);
      if (!existed) await writeFile(name, buf);
      return { type: 'STORED', hash, existed };
    }
    case 'ANALYSE': {
      const mono = mixdown(msg.channels);
      const { peaks, bucketsPerSec } = computePeaks(mono, msg.sampleRate);
      const bpm = estimateBpm(mono, msg.sampleRate);
      if (msg.hash) {
        const header = new Float32Array([PEAK_MAGIC, bucketsPerSec, bpm ?? 0, 0]);
        const file = new Float32Array(4 + peaks.length);
        file.set(header);
        file.set(peaks, 4);
        try {
          await writeFile(`peaks-${msg.hash}`, file);
        } catch {
          /* cache is optional */
        }
      }
      return { reply: { type: 'ANALYSED', peaks, bucketsPerSec, bpm }, transfer: [peaks.buffer] };
    }
    case 'PEAKS_GET': {
      try {
        const file = await (await fileHandle(`peaks-${msg.hash}`)).getFile();
        const all = new Float32Array(await file.arrayBuffer());
        if (all[0] !== Math.fround(PEAK_MAGIC)) throw new Error('bad cache');
        const peaks = all.slice(4);
        return {
          reply: { type: 'PEAKS', peaks, bucketsPerSec: all[1], bpm: all[2] || null },
          transfer: [peaks.buffer],
        };
      } catch {
        return { type: 'PEAKS', peaks: null };
      }
    }
    case 'DELETE': {
      await removeFile(`audio-${msg.hash}`);
      await removeFile(`peaks-${msg.hash}`);
      return { type: 'DELETED' };
    }
    default:
      throw new Error(`Unknown message ${msg.type}`);
  }
}

self.onmessage = async (e) => {
  const msg = e.data;
  try {
    const res = await handle(msg);
    const reply = res.reply ?? res;
    self.postMessage({ ...reply, id: msg.id }, { transfer: res.transfer ?? [] });
  } catch (err) {
    const name = err && err.name === 'QuotaExceededError' ? 'StorageQuotaError' : err?.name || 'Error';
    self.postMessage({ type: 'ERROR', id: msg.id, name, message: String(err?.message || err) });
  }
};
