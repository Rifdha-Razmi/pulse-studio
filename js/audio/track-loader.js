// @ts-check
/**
 * File → validation → OPFS (worker) → decode → peaks + BPM (worker) → deck.
 * Each step reports progress; a failure on one deck never touches the other.
 */
import { DecodeError, FileTooLargeError, UnsupportedFileError, isQuotaError } from '../util/errors.js';
import { storeFile, analyse, cachedPeaks, deleteAudio, readAudio } from '../storage/opfs.js';
import { peaks as peakStore } from '../app-context.js';
import { log } from '../util/diagnostics.js';

export const MAX_BYTES = 200 * 1024 * 1024;
export const MAX_SECONDS = 20 * 60;
const EXT = /\.(wav|wave|mp3|flac|ogg|oga|m4a|mp4|aac)$/i;
const MIME = /^audio\/|^video\/mp4$/;

/**
 * Pre-decode checks. Throws before any decoding happens.
 * @param {File} file
 */
export function validateFile(file) {
  if (!EXT.test(file.name) && !MIME.test(file.type)) throw new UnsupportedFileError();
  if (file.size === 0) throw new DecodeError();
  if (file.size > MAX_BYTES) {
    throw new FileTooLargeError(`This file is ${(file.size / 1048576).toFixed(0)} MB. The limit is 200 MB per file.`);
  }
}

/**
 * Read the duration from metadata without decoding (via a short-lived blob URL).
 * Resolves NaN when the browser can't tell.
 * @param {File} file
 */
export function probeDuration(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    audio.preload = 'metadata';
    const done = (/** @type {number} */ v) => {
      clearTimeout(timer);
      audio.removeAttribute('src');
      audio.load();
      URL.revokeObjectURL(url);
      resolve(v);
    };
    const timer = setTimeout(() => done(NaN), 3000);
    audio.onloadedmetadata = () => done(audio.duration);
    audio.onerror = () => done(NaN);
    audio.src = url;
  });
}

export class TrackLoader {
  /**
   * @param {ReturnType<typeof import('../store/store.js').createStore>} store
   * @param {import('./engine.js').AudioEngine} engine
   */
  constructor(store, engine) {
    this.store = store;
    this.engine = engine;
    this.tokens = { A: 0, B: 0 };
    /** @type {(err: unknown) => void} */
    this.onQuota = () => {};
  }

  /** @param {'A'|'B'} deck @param {number} p */
  progress(deck, p) {
    this.store.dispatch({ type: 'DECK_PROGRESS', deck, progress: p });
  }

  /**
   * Load a user file onto a deck.
   * @param {'A'|'B'} deck @param {File} file
   * @returns {Promise<boolean>}
   */
  async loadFile(deck, file) {
    const token = ++this.tokens[deck];
    const stale = () => token !== this.tokens[deck];
    let newlyStored = '';
    try {
      validateFile(file);
      if (this.engine.decks[deck].playing) this.engine.pause(deck);
      this.engine.clear(deck);
      peakStore.delete(deck);
      this.store.dispatch({ type: 'DECK_LOADING', deck, name: file.name, size: file.size, mime: file.type });

      const probed = await probeDuration(file);
      if (Number.isFinite(probed) && probed > MAX_SECONDS) {
        throw new FileTooLargeError(`This track is ${Math.round(probed / 60)} minutes long. The limit is 20 minutes.`);
      }
      if (stale()) return false;
      this.progress(deck, 0.15);

      let hash = '';
      try {
        const stored = await storeFile(file);
        hash = stored.hash;
        if (!stored.existed) newlyStored = hash;
      } catch (err) {
        // Keep mixing even if the file can't be persisted; tell the user why.
        if (isQuotaError(err)) this.onQuota(err);
        log('warn', `OPFS store failed: ${err}`);
      }
      if (stale()) return false;
      this.progress(deck, 0.4);

      const buffer = await this.engine.decode(await file.arrayBuffer());
      if (stale()) return false;
      if (buffer.duration > MAX_SECONDS) {
        throw new FileTooLargeError(`This track is ${Math.round(buffer.duration / 60)} minutes long. The limit is 20 minutes.`);
      }
      this.progress(deck, 0.7);
      await this.finish(deck, buffer, { name: file.name, hash, size: file.size, type: file.type }, token);
      return true;
    } catch (err) {
      if (newlyStored) deleteAudio(newlyStored).catch(() => {});
      if (stale()) return false;
      this.engine.clear(deck);
      peakStore.delete(deck);
      const message =
        err instanceof DecodeError || err instanceof UnsupportedFileError || err instanceof FileTooLargeError
          ? err.message
          : new DecodeError().message;
      if (!(err instanceof DecodeError || err instanceof UnsupportedFileError || err instanceof FileTooLargeError)) {
        log('error', `Load failed: ${err}`);
      }
      this.store.dispatch({ type: 'DECK_ERROR', deck, message });
      throw err;
    }
  }

  /**
   * Restore a deck from a saved session (audio read back from OPFS).
   * @param {'A'|'B'} deck @param {any} saved
   */
  async restore(deck, saved) {
    const token = ++this.tokens[deck];
    const t = saved.track;
    this.store.dispatch({ type: 'DECK_LOADING', deck, name: t.name, size: t.size, mime: t.type });
    const file = await readAudio(t.hash);
    if (token !== this.tokens[deck]) return false;
    if (!file) {
      this.store.dispatch({ type: 'DECK_ERROR', deck, message: `“${t.name}” is no longer stored on this device. Load it again.` });
      return false;
    }
    try {
      this.progress(deck, 0.4);
      const buffer = await this.engine.decode(await file.arrayBuffer());
      if (token !== this.tokens[deck]) return false;
      this.progress(deck, 0.7);
      await this.finish(deck, buffer, t, token, { rate: saved.rate, cueAt: saved.cueAt });
      return true;
    } catch (err) {
      this.store.dispatch({ type: 'DECK_ERROR', deck, message: new DecodeError().message });
      return false;
    }
  }

  /**
   * @param {'A'|'B'} deck @param {AudioBuffer} buffer
   * @param {{ name: string, hash: string, size: number, type: string }} meta
   * @param {number} token
   * @param {{ rate?: number, cueAt?: number }} [extra]
   */
  async finish(deck, buffer, meta, token, extra = {}) {
    let analysis = meta.hash ? await cachedPeaks(meta.hash).catch(() => null) : null;
    if (!analysis) analysis = await analyse(buffer, meta.hash);
    if (token !== this.tokens[deck]) return;
    peakStore.set(deck, { hash: meta.hash || `mem-${Date.now()}`, peaks: analysis.peaks, bucketsPerSec: analysis.bucketsPerSec });
    this.engine.setBuffer(deck, buffer);
    this.store.dispatch({
      type: 'DECK_READY',
      deck,
      track: { name: meta.name, hash: meta.hash || '', duration: buffer.duration, size: meta.size, type: meta.type },
      bpm: analysis.bpm,
      rate: extra.rate,
      cueAt: extra.cueAt,
    });
    if (typeof extra.cueAt === 'number') this.engine.seek(deck, extra.cueAt);
  }

  /** @param {'A'|'B'} deck */
  eject(deck) {
    this.tokens[deck]++;
    if (this.engine.decks[deck].playing) this.engine.pause(deck);
    this.engine.clear(deck);
    peakStore.delete(deck);
    this.store.dispatch({ type: 'DECK_EJECT', deck });
  }
}
