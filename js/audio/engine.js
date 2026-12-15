// @ts-check
import { Deck, dbToGain } from './deck.js';
import { telemetry, nowAbs } from '../app-context.js';
import { DecodeError } from '../util/errors.js';
import { log } from '../util/diagnostics.js';

/**
 * Audio graph (built once, reused):
 *   Deck A: Source → Trim → EQ low → EQ mid → EQ high → XfadeA ─┐
 *                                                              ├→ Analyser → Master → Limiter → Meter → out
 *   Deck B: Source → Trim → EQ low → EQ mid → EQ high → XfadeB ─┘
 *
 * The engine subscribes to store paths and turns state changes into
 * smoothed AudioParam changes. It never touches the DOM.
 */

const XF_STEPS = 128;

/** Equal-power gains for crossfader position x ∈ [0, 1]. @param {number} x */
export function equalPower(x) {
  return { a: Math.cos(x * 0.5 * Math.PI), b: Math.cos((1 - x) * 0.5 * Math.PI) };
}

/** Master volume percent → linear gain (perceptual square curve). @param {number} pct */
export const masterGain = (pct) => Math.pow(pct / 100, 2);

export class AudioEngine {
  /** @param {ReturnType<typeof import('../store/store.js').createStore>} store */
  constructor(store) {
    this.store = store;
    /** @type {AudioContext | null} */
    this.ctx = null;
    /** @type {Record<'A'|'B', Deck>} */
    this.decks = /** @type {any} */ ({});
    /** @type {Record<'A'|'B', AudioBuffer | null>} */
    this.buffers = { A: null, B: null };
    this.workletReady = false;
    this.transitionTimer = 0;
    this.fallbackMeterTimer = 0;
    /** @type {(() => void)[]} */
    this.unsubs = [];
    this.xfCurveA = new Float32Array(XF_STEPS);
    this.xfCurveB = new Float32Array(XF_STEPS);
  }

  async init() {
    this.build();
    this.subscribe();
    await this.loadWorklet();
  }

  build() {
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    this.ctx = ctx;
    this.xfadeA = ctx.createGain();
    this.xfadeB = ctx.createGain();
    this.analyser = new AnalyserNode(ctx, { fftSize: 2048, smoothingTimeConstant: 0.78 });
    this.master = ctx.createGain();
    this.limiter = new DynamicsCompressorNode(ctx, { threshold: -1, knee: 0, ratio: 20, attack: 0.002, release: 0.12 });
    this.xfadeA.connect(this.analyser);
    this.xfadeB.connect(this.analyser);
    this.analyser.connect(this.master).connect(this.limiter);
    this.limiter.connect(ctx.destination);

    this.decks.A = new Deck(ctx, 'A', this.xfadeA);
    this.decks.B = new Deck(ctx, 'B', this.xfadeB);
    for (const id of /** @type {const} */ (['A', 'B'])) {
      const deck = this.decks[id];
      deck.onEnded = () => {
        this.store.dispatch({ type: 'DECK_PLAYING', deck: id, playing: false });
        this.emitTransport(id);
      };
      if (this.buffers[id]) deck.setBuffer(this.buffers[id]);
    }

    const freq = this.analyser;
    telemetry.binCount = freq.frequencyBinCount;
    telemetry.sampleRate = ctx.sampleRate;
    telemetry.getFrequencyData = (arr) => freq.getByteFrequencyData(/** @type {any} */ (arr));
    telemetry.getPosition = (d) => this.decks[d].position();
    telemetry.getTransport = (d) => {
      const deck = this.decks[d];
      return { playing: deck.playing, position: deck.position(), rate: deck.rate, at: nowAbs() };
    };
    this.applyAll();
  }

  async loadWorklet() {
    const ctx = this.ctx;
    if (!ctx) return;
    try {
      if (!ctx.audioWorklet) throw new Error('AudioWorklet not supported');
      await ctx.audioWorklet.addModule(new URL('../workers/meter.worklet.js', import.meta.url));
      const meter = new AudioWorkletNode(ctx, 'meter-processor', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [2],
      });
      meter.port.onmessage = (e) => this.publishLevels(e.data);
      this.limiter.disconnect();
      this.limiter.connect(meter).connect(ctx.destination);
      this.meter = meter;
      this.workletReady = true;
    } catch (err) {
      // Fallback when the AudioWorklet meter cannot load: meter from the analyser on the main thread.
      log('warn', `Meter worklet unavailable, using main-thread meter: ${err}`);
      this.startFallbackMeter();
    }
  }

  startFallbackMeter() {
    const an = this.analyser;
    const buf = new Float32Array(an.fftSize);
    const tick = () => {
      an.getFloatTimeDomainData(buf);
      let pk = 0;
      let sq = 0;
      for (let i = 0; i < buf.length; i++) {
        const v = buf[i];
        const a = Math.abs(v);
        if (a > pk) pk = a;
        sq += v * v;
      }
      const g = masterGain(this.store.state.mixer.master);
      const peak = pk * g > 0 ? 20 * Math.log10(pk * g) : -Infinity;
      const rms = sq > 0 ? 20 * Math.log10(Math.sqrt(sq / buf.length) * g) : -Infinity;
      this.publishLevels({ peakL: peak, peakR: peak, rmsL: rms, rmsR: rms });
    };
    this.fallbackMeterTimer = window.setInterval(tick, 1000 / 30);
  }

  /** @param {{ peakL: number, peakR: number, rmsL: number, rmsR: number }} lv */
  publishLevels(lv) {
    const l = telemetry.levels;
    l.peakL = lv.peakL;
    l.peakR = lv.peakR;
    l.rmsL = lv.rmsL;
    l.rmsR = lv.rmsR;
    for (const fn of telemetry.levelListeners) fn();
  }

  subscribe() {
    const s = this.store;
    for (const id of /** @type {const} */ (['A', 'B'])) {
      for (const band of /** @type {const} */ (['low', 'mid', 'high'])) {
        this.unsubs.push(s.subscribe(`decks.${id}.eq.${band}`, (v) => this.decks[id].setEq(band, v)));
      }
      this.unsubs.push(s.subscribe(`decks.${id}.gainDb`, (v) => this.decks[id].setGain(v)));
      this.unsubs.push(
        s.subscribe(`decks.${id}.rate`, (v) => {
          this.decks[id].setRate(v);
          this.emitTransport(id);
        }),
      );
    }
    this.unsubs.push(s.subscribe('mixer.master', (v) => this.setParam(this.master.gain, masterGain(v))));
    this.unsubs.push(s.subscribe('mixer', () => this.applyCrossfader()));
  }

  /** Push the whole current state into the graph (used after build/rebuild). */
  applyAll() {
    const st = this.store.state;
    for (const id of /** @type {const} */ (['A', 'B'])) {
      const d = st.decks[id];
      const deck = this.decks[id];
      deck.low.gain.value = d.eq.low;
      deck.mid.gain.value = d.eq.mid;
      deck.high.gain.value = d.eq.high;
      deck.gainDb = d.gainDb;
      deck.trim.gain.value = dbToGain(d.gainDb);
      deck.rate = d.rate;
    }
    this.master.gain.value = masterGain(st.mixer.master);
    const g = equalPower(st.mixer.crossfader / 100);
    this.xfadeA.gain.value = g.a;
    this.xfadeB.gain.value = g.b;
    this.lastXf = st.mixer.crossfader;
    this.lastTransitionId = null;
  }

  /** @param {AudioParam} param @param {number} value */
  setParam(param, value) {
    if (!this.ctx) return;
    param.setTargetAtTime(value, this.ctx.currentTime, 0.012);
  }

  /** Hold an AudioParam at its current value, cancelling future automation. @param {AudioParam} p */
  hold(p) {
    const now = /** @type {AudioContext} */ (this.ctx).currentTime;
    if (typeof p.cancelAndHoldAtTime === 'function') {
      p.cancelAndHoldAtTime(now);
    } else {
      const v = p.value;
      p.cancelScheduledValues(now);
      p.setValueAtTime(v, now);
    }
  }

  applyCrossfader() {
    const ctx = this.ctx;
    if (!ctx) return;
    const m = this.store.state.mixer;
    const t = m.transition;
    if (t && t.id === this.lastTransitionId && m.crossfader === this.lastXf) return;
    if (!t && m.crossfader === this.lastXf && !this.lastTransitionId) return;

    clearTimeout(this.transitionTimer);
    this.hold(this.xfadeA.gain);
    this.hold(this.xfadeB.gain);

    if (t) {
      const elapsed = (performance.now() - t.startedAt) / 1000;
      const remaining = t.durationSec - elapsed;
      this.lastTransitionId = t.id;
      this.lastXf = m.crossfader;
      if (remaining > 0.05) {
        // Equal-power transition scheduled with AudioParam automation (cancellable).
        const startX = (t.from + (t.to - t.from) * Math.max(0, elapsed / t.durationSec)) / 100;
        const endX = t.to / 100;
        for (let i = 0; i < XF_STEPS; i++) {
          const x = startX + ((endX - startX) * i) / (XF_STEPS - 1);
          const g = equalPower(x);
          this.xfCurveA[i] = g.a;
          this.xfCurveB[i] = g.b;
        }
        const at = ctx.currentTime + 0.005;
        this.xfadeA.gain.setValueCurveAtTime(this.xfCurveA, at, remaining);
        this.xfadeB.gain.setValueCurveAtTime(this.xfCurveB, at, remaining);
        const id = t.id;
        this.transitionTimer = window.setTimeout(() => {
          this.store.dispatch({ type: 'END_TRANSITION', id });
        }, remaining * 1000 + 30);
        return;
      }
      this.store.dispatch({ type: 'END_TRANSITION', id: t.id });
    }
    this.lastTransitionId = null;
    this.lastXf = m.crossfader;
    const g = equalPower(m.crossfader / 100);
    // Time constant 12 ms → effectively a ≥ 10 ms ramp, no clicks.
    this.xfadeA.gain.setTargetAtTime(g.a, ctx.currentTime, 0.012);
    this.xfadeB.gain.setTargetAtTime(g.b, ctx.currentTime, 0.012);
  }

  async resume() {
    if (this.ctx && this.ctx.state === 'suspended') await this.ctx.resume();
  }

  /** @param {'A'|'B'} id */
  async play(id) {
    await this.resume();
    const deck = this.decks[id];
    if (!deck.buffer) return;
    deck.play();
    this.store.dispatch({ type: 'DECK_PLAYING', deck: id, playing: true });
    this.emitTransport(id);
  }

  /** @param {'A'|'B'} id */
  pause(id) {
    this.decks[id].pause();
    this.store.dispatch({ type: 'DECK_PLAYING', deck: id, playing: false });
    this.emitTransport(id);
  }

  /** @param {'A'|'B'} id */
  async toggle(id) {
    if (this.decks[id].playing) this.pause(id);
    else await this.play(id);
  }

  /**
   * DJ cue: while playing → jump back to the cue point and stop.
   * While paused → set the cue point here.
   * @param {'A'|'B'} id
   */
  cue(id) {
    const deck = this.decks[id];
    if (!deck.buffer) return;
    const cueAt = this.store.state.decks[id].cueAt;
    if (deck.playing) {
      deck.pause();
      deck.seek(cueAt);
      this.store.dispatch({ type: 'DECK_PLAYING', deck: id, playing: false });
    } else {
      this.store.dispatch({ type: 'DECK_CUE', deck: id, cueAt: deck.position() });
    }
    this.emitTransport(id);
  }

  /** @param {'A'|'B'} id @param {number} seconds */
  seek(id, seconds) {
    this.decks[id].seek(seconds);
    this.emitTransport(id);
  }

  /** @param {'A'|'B'} id */
  emitTransport(id) {
    for (const fn of telemetry.transportListeners) fn(id);
  }

  /**
   * Decode audio. decodeAudioData runs on the browser's own decoding thread.
   * @param {ArrayBuffer} data
   * @returns {Promise<AudioBuffer>}
   */
  async decode(data) {
    const ctx = /** @type {AudioContext} */ (this.ctx);
    try {
      return await new Promise((resolve, reject) => {
        const p = ctx.decodeAudioData(data, resolve, reject);
        if (p && typeof p.then === 'function') p.then(resolve, reject);
      });
    } catch {
      throw new DecodeError();
    }
  }

  /** @param {'A'|'B'} id @param {AudioBuffer | null} buffer */
  setBuffer(id, buffer) {
    this.buffers[id] = buffer;
    this.decks[id].setBuffer(buffer);
    this.decks[id].rate = this.store.state.decks[id].rate;
    this.emitTransport(id);
  }

  /** Release a deck's decoded audio. @param {'A'|'B'} id */
  clear(id) {
    this.setBuffer(id, null);
  }

  /** Close the context on pagehide (bfcache); rebuild on pageshow. */
  async suspendForPageHide() {
    for (const id of /** @type {const} */ (['A', 'B'])) {
      if (this.decks[id].playing) this.pause(id);
    }
    clearTimeout(this.transitionTimer);
    clearInterval(this.fallbackMeterTimer);
    const ctx = this.ctx;
    this.ctx = null;
    await ctx?.close();
  }

  async rebuildAfterPageShow() {
    const positions = { A: this.decks.A.offset, B: this.decks.B.offset };
    this.build();
    this.decks.A.offset = positions.A;
    this.decks.B.offset = positions.B;
    await this.loadWorklet();
  }
}
