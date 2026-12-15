// @ts-check
/**
 * One playback channel. The node chain (Trim → EQ low → EQ mid → EQ high → output)
 * is built once. AudioBufferSourceNode is single-use, so a fresh source is created
 * on every play/seek and connected to the persistent chain.
 */

const DECLICK = 0.006; // seconds — short gain ramp around starts/stops to avoid pops

/** @param {number} db */
export const dbToGain = (db) => Math.pow(10, db / 20);

export class Deck {
  /**
   * @param {AudioContext} ctx
   * @param {'A'|'B'} id
   * @param {AudioNode} output
   */
  constructor(ctx, id, output) {
    this.ctx = ctx;
    this.id = id;
    this.trim = ctx.createGain();
    this.low = new BiquadFilterNode(ctx, { type: 'lowshelf', frequency: 250, gain: 0 });
    this.mid = new BiquadFilterNode(ctx, { type: 'peaking', frequency: 1000, Q: 0.9, gain: 0 });
    this.high = new BiquadFilterNode(ctx, { type: 'highshelf', frequency: 4000, gain: 0 });
    this.trim.connect(this.low).connect(this.mid).connect(this.high).connect(output);
    /** @type {AudioBuffer | null} */
    this.buffer = null;
    /** @type {AudioBufferSourceNode | null} */
    this.source = null;
    this.offset = 0; // track seconds at `anchor`
    this.anchor = 0; // ctx time when offset was valid
    this.rate = 1;
    this.gainDb = 0;
    this.playing = false;
    /** @type {() => void} */
    this.onEnded = () => {};
  }

  get duration() {
    return this.buffer ? this.buffer.duration : 0;
  }

  /** Current position in track seconds. */
  position() {
    if (!this.playing) return this.offset;
    const p = this.offset + Math.max(0, this.ctx.currentTime - this.anchor) * this.rate;
    return Math.min(p, this.duration);
  }

  /** @param {AudioBuffer | null} buffer */
  setBuffer(buffer) {
    this.stop();
    this.buffer = buffer;
    this.offset = 0;
  }

  /** @param {number} [delay] seconds to wait before starting (lets a previous source fade out) */
  play(delay = 0) {
    if (!this.buffer || this.playing) return;
    if (this.offset >= this.duration - 0.02) this.offset = 0;
    const now = this.ctx.currentTime + delay;
    const src = new AudioBufferSourceNode(this.ctx, { buffer: this.buffer, playbackRate: this.rate });
    src.connect(this.trim);
    src.onended = () => {
      src.disconnect();
      if (src !== this.source) return; // replaced by a newer source (seek/stop)
      this.source = null;
      this.playing = false;
      this.offset = this.duration;
      this.onEnded();
    };
    const target = dbToGain(this.gainDb);
    this.trim.gain.cancelScheduledValues(now);
    this.trim.gain.setValueAtTime(0, now);
    this.trim.gain.linearRampToValueAtTime(target, now + DECLICK);
    src.start(now, this.offset);
    this.source = src;
    this.anchor = now;
    this.playing = true;
  }

  pause() {
    if (!this.playing) return;
    this.offset = this.position();
    this.stop();
  }

  /** Stop the current source with a tiny fade (no click). Keeps offset. */
  stop() {
    const src = this.source;
    this.source = null;
    this.playing = false;
    if (!src) return;
    const now = this.ctx.currentTime;
    const g = this.trim.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(0, now + DECLICK);
    g.setValueAtTime(dbToGain(this.gainDb), now + DECLICK * 2);
    try {
      src.stop(now + DECLICK);
    } catch {
      /* already stopped */
    }
  }

  /** @param {number} seconds */
  seek(seconds) {
    const t = Math.max(0, Math.min(seconds, this.duration));
    if (this.playing) {
      this.stop();
      this.offset = t;
      this.play(DECLICK);
    } else {
      this.offset = t;
    }
  }

  /** @param {number} rate */
  setRate(rate) {
    if (this.playing) {
      this.offset = this.position();
      this.anchor = this.ctx.currentTime;
      this.source?.playbackRate.setTargetAtTime(rate, this.ctx.currentTime, 0.01);
    }
    this.rate = rate;
  }

  /** @param {'low'|'mid'|'high'} band @param {number} db */
  setEq(band, db) {
    this[band].gain.setTargetAtTime(db, this.ctx.currentTime, 0.015);
  }

  /** @param {number} db */
  setGain(db) {
    this.gainDb = db;
    this.trim.gain.setTargetAtTime(dbToGain(db), this.ctx.currentTime, 0.015);
  }

  /** Release the decoded audio so it can be garbage-collected. */
  clear() {
    this.setBuffer(null);
  }
}
