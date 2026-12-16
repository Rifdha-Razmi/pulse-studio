// @ts-check
/**
 * Initial state and every action the app can dispatch.
 * Undoable actions change the mix; transport, loading and UI actions do not.
 */

export const BANDS = /** @type {const} */ (['low', 'mid', 'high']);
export const DECKS = /** @type {const} */ (['A', 'B']);
export const LIMITS = Object.freeze({
  eq: { min: -12, max: 12 },
  gain: { min: -24, max: 6 },
  rate: { min: 0.5, max: 2 },
  bpm: { min: 60, max: 180 },
  duration: { min: 0.5, max: 32 },
});

/** @param {number} v @param {number} a @param {number} b */
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
/** @param {number} v */
const r1 = (v) => Math.round(v * 10) / 10;

export function createDeckState() {
  return {
    status: 'empty', // empty | loading | ready | error
    track: null, // { name, hash, duration, size, type }
    error: '',
    progress: 0,
    playing: false,
    cueAt: 0,
    eq: { low: 0, mid: 0, high: 0 },
    gainDb: 0,
    rate: 1,
    bpm: null, // detected original BPM
  };
}

export function createInitialState() {
  return {
    decks: { A: createDeckState(), B: createDeckState() },
    mixer: {
      crossfader: 50, // 0 = Deck A, 100 = Deck B
      master: 80, // percent
      transition: null, // { from, to, durationSec, startedAt, id }
    },
    ui: {
      theme: 'system',
      ai: { mode: 'basic', availability: 'unavailable', progress: 0, badgeDismissed: false },
      voice: { status: 'unsupported', reason: '', transcript: '' },
      save: 'idle', // idle | saving | saved | error
    },
  };
}

/** Deck whose sound is dominant right now. @param {any} s @returns {'A'|'B'} */
export function activeDeck(s) {
  const x = s.mixer.crossfader;
  if (x < 50) return 'A';
  if (x > 50) return 'B';
  if (s.decks.B.playing && !s.decks.A.playing) return 'B';
  return 'A';
}

/** @param {'A'|'B'} d @returns {'A'|'B'} */
export const otherDeck = (d) => (d === 'A' ? 'B' : 'A');

/** Current tempo of a deck after its playback rate, or null. @param {any} deck */
export function effectiveBpm(deck) {
  return deck.bpm ? r1(deck.bpm * deck.rate) : null;
}

/** @param {any} s @param {any} a */
function applyPlanAction(s, a, now) {
  switch (a.type) {
    case 'eq':
      s.decks[a.deck].eq[a.band] = r1(clamp(a.gainDb, LIMITS.eq.min, LIMITS.eq.max));
      break;
    case 'tempo': {
      const d = s.decks[a.deck];
      if (d.bpm) d.rate = Math.round(clamp(a.bpm / d.bpm, LIMITS.rate.min, LIMITS.rate.max) * 10000) / 10000;
      break;
    }
    case 'crossfade': {
      const to = a.to === 'A' ? 0 : a.to === 'B' ? 100 : 50;
      const from = s.mixer.crossfader;
      if (from === to) break;
      s.mixer.transition = { from, to, durationSec: a.durationSec, startedAt: now, id: `t${now}` };
      s.mixer.crossfader = to;
      break;
    }
  }
}

/** @type {Record<string, import('./store.js').Handler>} */
export const handlers = {
  // Undoable mix actions
  SET_EQ: {
    undoable: true,
    label: (a) => `Deck ${a.deck} ${a.band} EQ`,
    reduce(s, a) {
      s.decks[a.deck].eq[a.band] = r1(clamp(a.gainDb, LIMITS.eq.min, LIMITS.eq.max));
    },
  },
  SET_GAIN: {
    undoable: true,
    label: (a) => `Deck ${a.deck} gain`,
    reduce(s, a) {
      s.decks[a.deck].gainDb = r1(clamp(a.gainDb, LIMITS.gain.min, LIMITS.gain.max));
    },
  },
  SET_CROSSFADER: {
    undoable: true,
    label: () => 'Crossfader',
    reduce(s, a) {
      s.mixer.transition = null;
      s.mixer.crossfader = Math.round(clamp(a.value, 0, 100));
    },
  },
  SET_MASTER: {
    undoable: true,
    label: () => 'Master volume',
    reduce(s, a) {
      s.mixer.master = Math.round(clamp(a.value, 0, 100));
    },
  },
  SYNC_TEMPO: {
    undoable: true,
    label: () => 'Sync Deck B to Deck A',
    reduce(s) {
      const a = s.decks.A;
      const b = s.decks.B;
      if (!a.bpm || !b.bpm) return;
      b.rate = Math.round(clamp((a.bpm * a.rate) / b.bpm, LIMITS.rate.min, LIMITS.rate.max) * 10000) / 10000;
    },
  },
  APPLY_PLAN: {
    undoable: true,
    label: (a) => `Vibe: ${a.plan.summary}`,
    reduce(s, a) {
      for (const act of a.plan.actions) applyPlanAction(s, act, a.now);
    },
  },
  CANCEL_TRANSITION: {
    undoable: true,
    label: () => 'Cancel transition',
    reduce(s, a) {
      if (!s.mixer.transition) return;
      s.mixer.transition = null;
      s.mixer.crossfader = Math.round(clamp(a.value, 0, 100));
    },
  },
  LOAD_PRESET: {
    undoable: true,
    label: (a) => `Preset: ${a.preset.name}`,
    reduce(s, a) {
      const m = a.preset.mix;
      for (const d of DECKS) {
        for (const b of BANDS) s.decks[d].eq[b] = r1(clamp(m.decks[d].eq[b], -12, 12));
        s.decks[d].gainDb = r1(clamp(m.decks[d].gainDb, LIMITS.gain.min, LIMITS.gain.max));
      }
      s.mixer.transition = null;
      s.mixer.crossfader = clamp(m.crossfader, 0, 100);
      s.mixer.master = clamp(m.master, 0, 100);
    },
  },

  // Not undoable: transport, loading, UI
  END_TRANSITION: {
    reduce(s, a) {
      if (s.mixer.transition && s.mixer.transition.id === a.id) s.mixer.transition = null;
    },
  },
  DECK_LOADING: {
    reduce(s, a) {
      const d = s.decks[a.deck];
      d.status = 'loading';
      d.error = '';
      d.progress = 0.05;
      d.playing = false;
      d.track = { name: a.name, hash: '', duration: 0, size: a.size ?? 0, type: a.mime ?? '' };
      d.bpm = null;
      d.rate = 1;
      d.cueAt = 0;
    },
  },
  DECK_PROGRESS: {
    reduce(s, a) {
      s.decks[a.deck].progress = a.progress;
    },
  },
  DECK_READY: {
    reduce(s, a) {
      const d = s.decks[a.deck];
      d.status = 'ready';
      d.progress = 1;
      d.error = '';
      d.track = a.track;
      d.bpm = a.bpm ?? null;
      if (typeof a.rate === 'number') d.rate = a.rate;
      if (typeof a.cueAt === 'number') d.cueAt = a.cueAt;
    },
  },
  DECK_ERROR: {
    reduce(s, a) {
      const d = s.decks[a.deck];
      d.status = 'error';
      d.error = a.message;
      d.progress = 0;
      d.playing = false;
      d.track = null;
      d.bpm = null;
    },
  },
  DECK_EJECT: {
    reduce(s, a) {
      const d = s.decks[a.deck];
      d.status = 'empty';
      d.track = null;
      d.error = '';
      d.progress = 0;
      d.playing = false;
      d.cueAt = 0;
      d.bpm = null;
      d.rate = 1;
    },
  },
  DECK_PLAYING: {
    reduce(s, a) {
      s.decks[a.deck].playing = !!a.playing;
    },
  },
  DECK_CUE: {
    reduce(s, a) {
      s.decks[a.deck].cueAt = Math.max(0, a.cueAt);
    },
  },
  RESTORE_MIX: {
    reduce(s, a) {
      const m = a.mix;
      for (const d of DECKS) {
        const src = m.decks?.[d];
        if (!src) continue;
        for (const b of BANDS) s.decks[d].eq[b] = r1(clamp(src.eq?.[b] ?? 0, -12, 12));
        s.decks[d].gainDb = r1(clamp(src.gainDb ?? 0, LIMITS.gain.min, LIMITS.gain.max));
      }
      s.mixer.transition = null;
      s.mixer.crossfader = clamp(m.crossfader ?? 50, 0, 100);
      s.mixer.master = clamp(m.master ?? 80, 0, 100);
    },
  },
  SET_THEME: {
    reduce(s, a) {
      s.ui.theme = a.theme;
    },
  },
  SET_AI: {
    reduce(s, a) {
      for (const k of Object.keys(a.ai)) s.ui.ai[k] = a.ai[k];
    },
  },
  SET_VOICE: {
    reduce(s, a) {
      for (const k of Object.keys(a.voice)) s.ui.voice[k] = a.voice[k];
    },
  },
  SET_SAVE: {
    reduce(s, a) {
      s.ui.save = a.save;
    },
  },
};
