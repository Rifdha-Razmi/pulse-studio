// @ts-check
/**
 * Presets, sessions and settings in IndexedDB; audio garbage collection in OPFS.
 * Sessions autosave (debounced 1 s after the last change).
 */
import * as idb from './idb.js';
import { deleteAudio, listAudio } from './opfs.js';
import { isQuotaError, StorageQuotaError } from '../util/errors.js';
import { log } from '../util/diagnostics.js';
import { DECKS, BANDS } from '../store/actions.js';

const MAX_SESSIONS = 20;
const SETTINGS_KEY = 'prefs';

export class SessionService {
  /** @param {ReturnType<typeof import('../store/store.js').createStore>} store */
  constructor(store) {
    this.store = store;
    this.id = crypto.randomUUID();
    this.createdAt = Date.now();
    this.activeMs = 0;
    this.saveTimer = 0;
    this.activeTimer = 0;
    /** @type {any} */
    this.settings = { key: SETTINGS_KEY, theme: 'system', inputMode: 'text', dismissedTips: {}, lastSessionId: null, persistRequested: false };
    /** @type {(err: unknown) => void} */
    this.onQuota = () => {};
    /** @type {() => void} */
    this.onSaved = () => {};
  }

  async loadSettings() {
    try {
      const s = await idb.get('settings', SETTINGS_KEY);
      if (s) this.settings = { ...this.settings, ...s };
    } catch (err) {
      log('warn', `Settings load failed: ${err}`);
    }
    return this.settings;
  }

  /** @param {Record<string, unknown>} patch */
  async saveSettings(patch) {
    this.settings = { ...this.settings, ...patch };
    try {
      await idb.put('settings', this.settings);
    } catch (err) {
      if (isQuotaError(err)) this.onQuota(err);
      log('warn', `Settings save failed: ${err}`);
    }
  }

  /** Count visible time toward the session duration. */
  startClock() {
    clearInterval(this.activeTimer);
    this.activeTimer = window.setInterval(() => {
      if (!document.hidden) this.activeMs += 5000;
    }, 5000);
  }

  scheduleSave() {
    clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => this.save(), 1000);
  }

  /** Plain record of the current session. */
  record() {
    const s = this.store.snapshot();
    /** @type {Record<string, any>} */
    const decks = {};
    for (const d of DECKS) {
      const x = s.decks[d];
      decks[d] = {
        track: x.status === 'ready' && x.track?.hash ? x.track : null,
        eq: x.eq,
        gainDb: x.gainDb,
        rate: x.rate,
        bpm: x.bpm,
        cueAt: x.cueAt,
      };
    }
    return {
      id: this.id,
      createdAt: this.createdAt,
      updatedAt: Date.now(),
      activeMs: this.activeMs,
      decks,
      mixer: { crossfader: s.mixer.crossfader, master: s.mixer.master },
      history: this.store.history.summary(10),
    };
  }

  async save() {
    clearTimeout(this.saveTimer);
    this.store.dispatch({ type: 'SET_SAVE', save: 'saving' });
    try {
      await idb.put('sessions', this.record());
      if (this.settings.lastSessionId !== this.id) await this.saveSettings({ lastSessionId: this.id });
      if (!this.settings.persistRequested) {
        // Ask once, on the first save, for storage that the browser won't evict.
        await this.saveSettings({ persistRequested: true });
        try {
          await navigator.storage?.persist?.();
        } catch {
          /* optional */
        }
      }
      await this.prune();
      this.store.dispatch({ type: 'SET_SAVE', save: 'saved' });
      this.onSaved();
    } catch (err) {
      this.store.dispatch({ type: 'SET_SAVE', save: 'error' });
      log('error', `Session save failed: ${err}`);
      if (isQuotaError(err)) this.onQuota(err instanceof StorageQuotaError ? err : new StorageQuotaError());
    }
  }

  /** Newest first. */
  async list() {
    return idb.all('sessions', 'updatedAt', 'prev');
  }

  /** @param {string} id */
  async get(id) {
    return idb.get('sessions', id);
  }

  /** Keep the newest 20 sessions; never prune the current one. */
  async prune() {
    const all = await this.list();
    const extra = all.filter((s) => s.id !== this.id).slice(MAX_SESSIONS - 1);
    for (const s of extra) await idb.del('sessions', s.id);
    if (extra.length) await this.collectGarbage();
  }

  /** @param {string} id */
  async remove(id) {
    await idb.del('sessions', id);
    await this.collectGarbage();
  }

  /** Delete OPFS audio no session or deck references. */
  async collectGarbage() {
    try {
      const keep = new Set();
      for (const s of await this.list()) for (const d of DECKS) if (s.decks?.[d]?.track?.hash) keep.add(s.decks[d].track.hash);
      for (const d of DECKS) {
        const h = this.store.state.decks[d].track?.hash;
        if (h) keep.add(h);
      }
      for (const hash of await listAudio()) if (!keep.has(hash)) await deleteAudio(hash);
    } catch (err) {
      log('warn', `GC failed: ${err}`);
    }
  }

  /** @param {any} [from] continue an existing session record */
  begin(from) {
    if (from) {
      this.id = from.id;
      this.createdAt = from.createdAt;
      this.activeMs = from.activeMs || 0;
    } else {
      this.id = crypto.randomUUID();
      this.createdAt = Date.now();
      this.activeMs = 0;
    }
    this.store.history.clear();
  }

  async listPresets() {
    return idb.all('presets', 'updatedAt', 'prev');
  }

  /** @param {string} name */
  async savePreset(name) {
    const s = this.store.snapshot();
    const existing = (await this.listPresets()).find((p) => p.name.toLowerCase() === name.toLowerCase());
    /** @type {Record<string, any>} */
    const decks = {};
    for (const d of DECKS) {
      decks[d] = { eq: {}, gainDb: s.decks[d].gainDb };
      for (const b of BANDS) decks[d].eq[b] = s.decks[d].eq[b];
    }
    const preset = {
      id: existing?.id ?? crypto.randomUUID(),
      name,
      createdAt: existing?.createdAt ?? Date.now(),
      updatedAt: Date.now(),
      mix: { decks, crossfader: s.mixer.crossfader, master: s.mixer.master },
    };
    await idb.put('presets', preset);
    if (!this.settings.persistRequested) {
      await this.saveSettings({ persistRequested: true });
      try {
        await navigator.storage?.persist?.();
      } catch {
        /* optional */
      }
    }
    return preset;
  }

  /** @param {string} id */
  getPreset(id) {
    return idb.get('presets', id);
  }

  /** @param {string} id */
  deletePreset(id) {
    return idb.del('presets', id);
  }
}

/** Human storage figures. */
export async function storageEstimate() {
  try {
    const e = await navigator.storage.estimate();
    const persisted = (await navigator.storage.persisted?.()) ?? false;
    return { usage: e.usage ?? 0, quota: e.quota ?? 0, persisted };
  } catch {
    return { usage: 0, quota: 0, persisted: false };
  }
}

/** @param {number} bytes */
export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}
