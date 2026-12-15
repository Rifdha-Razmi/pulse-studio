// @ts-check
/**
 * Shared, framework-free "context" so components can reach the store
 * without importing the audio engine or other services.
 *
 * telemetry: per-frame data the engine publishes (positions, levels, spectrum)
 * that is too fast-changing to live in the store.
 */

/** @type {{ store: ReturnType<typeof import('./store/store.js').createStore> | null }} */
export const app = { store: null };

/** Waveform peaks per deck, keyed by deck id. */
export const peaks = new Map();

export const telemetry = {
  /** @type {(deck: 'A'|'B') => number} seconds */
  getPosition: (_deck) => 0,
  /** @type {(deck: 'A'|'B') => { playing: boolean, position: number, rate: number, at: number }} */
  getTransport: (_deck) => ({ playing: false, position: 0, rate: 1, at: 0 }),
  /** Fill a Uint8Array with the master spectrum. @type {(arr: Uint8Array) => void} */
  getFrequencyData: (_arr) => {},
  binCount: 1024,
  sampleRate: 48000,
  /** Latest master levels in dBFS. */
  levels: { peakL: -Infinity, peakR: -Infinity, rmsL: -Infinity, rmsR: -Infinity },
  /** Ring buffer of visualiser frame times (ms) for the FPS log. */
  frameTimes: new Float32Array(3600),
  frameIndex: 0,
  frameCount: 0,
  /** @type {Set<() => void>} */
  levelListeners: new Set(),
  /** @type {Set<(deck: 'A'|'B') => void>} */
  transportListeners: new Set(),
};

/** Absolute clock shared by main thread and workers (different timeOrigins). */
export const nowAbs = () => performance.timeOrigin + performance.now();
