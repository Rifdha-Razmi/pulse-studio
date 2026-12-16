// @ts-check
/**
 * Scrolling waveform renderer. Used inside waveform.worker.js with an OffscreenCanvas,
 * or on the main thread as a fallback. No allocations inside the frame loop.
 *
 * Layout: a zoomed, scrolling view with a centred playhead, plus a thin overview strip
 * of the whole track underneath (cached once per track/size/theme).
 */

const WINDOW_SEC = 10;
const now = () => performance.timeOrigin + performance.now();

export class WaveformRenderer {
  /**
   * @param {HTMLCanvasElement | OffscreenCanvas} canvas
   */
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d', { alpha: true }));
    this.cssW = 0;
    this.cssH = 0;
    this.dpr = 1;
    /** @type {Float32Array | null} */
    this.peaks = null;
    this.bps = 150;
    this.duration = 0;
    this.scale = 1;
    this.transport = { playing: false, position: 0, rate: 1, at: 0 };
    this.cueAt = 0;
    this.colors = { wave: '#888', played: '#ccc', playhead: '#fff', cue: '#fa0', grid: '#333', dim: '#555' };
    /** @type {OffscreenCanvas | HTMLCanvasElement | null} */
    this.overview = null;
    this.overviewDirty = true;
    this.frame = 0;
    this.lastT = 0;
    this.slow = 0;
    this.odd = false;
    this.reducedUntil = 0;
    this.loop = this.loop.bind(this);
    this.raf =
      typeof requestAnimationFrame === 'function'
        ? (/** @type {FrameRequestCallback} */ fn) => requestAnimationFrame(fn)
        : (/** @type {FrameRequestCallback} */ fn) => /** @type {any} */ (setTimeout(() => fn(performance.now()), 16));
    // Wrapped in arrows: calling a detached cancelAnimationFrame throws "Illegal invocation".
    this.caf =
      typeof cancelAnimationFrame === 'function'
        ? (/** @type {number} */ id) => cancelAnimationFrame(id)
        : (/** @type {number} */ id) => clearTimeout(id);
  }

  /** @param {number} w @param {number} h @param {number} dpr */
  setSize(w, h, dpr) {
    this.cssW = Math.max(1, Math.floor(w));
    this.cssH = Math.max(1, Math.floor(h));
    this.dpr = dpr || 1;
    this.canvas.width = Math.round(this.cssW * this.dpr);
    this.canvas.height = Math.round(this.cssH * this.dpr);
    this.overviewDirty = true;
    this.draw();
  }

  /** @param {Float32Array | null} peaks @param {number} bps @param {number} duration */
  setPeaks(peaks, bps, duration) {
    this.peaks = peaks;
    this.bps = bps || 150;
    this.duration = duration || 0;
    let max = 0;
    if (peaks) for (let i = 0; i < peaks.length; i++) max = Math.max(max, Math.abs(peaks[i]));
    this.scale = max > 0 ? 0.95 / max : 1;
    this.overviewDirty = true;
    this.draw();
  }

  /** @param {{ playing: boolean, position: number, rate: number, at: number }} t */
  setTransport(t) {
    this.transport = t;
    if (t.playing) this.start();
    else this.draw();
  }

  /** @param {number} t */
  setCue(t) {
    this.cueAt = t;
    this.draw();
  }

  /** @param {Record<string, string>} c */
  setColors(c) {
    Object.assign(this.colors, c);
    this.overviewDirty = true;
    this.draw();
  }

  position() {
    const t = this.transport;
    if (!t.playing) return t.position;
    return Math.min(this.duration, t.position + ((now() - t.at) / 1000) * t.rate);
  }

  start() {
    if (this.frame) return;
    this.frame = this.raf(this.loop);
  }

  /**
   * Draws every frame (FR-02). Like the spectrum (PRD 2.5), it backs off under load:
   * after 30 frames in a row longer than 16.7 ms it draws every other frame for 10 s, then tries again.
   * @param {number} [t]
   */
  loop(t = performance.now()) {
    this.frame = 0;
    const dt = t - this.lastT;
    this.lastT = t;
    if (dt > 16.7 * 1.15 && dt < 250) this.slow++;
    else this.slow = 0;
    if (this.slow >= 30) {
      this.reducedUntil = t + 10000;
      this.slow = 0;
    }
    this.odd = !this.odd;
    if (t >= this.reducedUntil || this.odd) this.draw();
    if (this.transport.playing) this.frame = this.raf(this.loop);
  }

  stop() {
    if (this.frame) this.caf(this.frame);
    this.frame = 0;
  }

  layout() {
    const H = this.canvas.height;
    const gap = Math.round(6 * this.dpr);
    const ovH = Math.round(Math.max(14, this.cssH * 0.2) * this.dpr);
    return { mainH: H - ovH - gap, ovY: H - ovH, ovH };
  }

  buildOverview() {
    const W = this.canvas.width;
    const { ovH } = this.layout();
    if (!this.overview || this.overview.width !== W || this.overview.height !== ovH) {
      this.overview =
        typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(W, ovH) : Object.assign(document.createElement('canvas'), { width: W, height: ovH });
    }
    const c = /** @type {CanvasRenderingContext2D} */ (this.overview.getContext('2d'));
    c.clearRect(0, 0, W, ovH);
    const p = this.peaks;
    if (!p) return;
    const buckets = p.length / 2;
    const mid = ovH / 2;
    c.fillStyle = this.colors.dim;
    for (let x = 0; x < W; x++) {
      const b0 = Math.floor((x / W) * buckets);
      const b1 = Math.max(b0 + 1, Math.floor(((x + 1) / W) * buckets));
      let lo = 0;
      let hi = 0;
      for (let b = b0; b < b1 && b < buckets; b++) {
        if (p[b * 2] < lo) lo = p[b * 2];
        if (p[b * 2 + 1] > hi) hi = p[b * 2 + 1];
      }
      const y0 = mid - hi * this.scale * mid;
      const y1 = mid - lo * this.scale * mid;
      c.fillRect(x, y0, 1, Math.max(1, y1 - y0));
    }
    this.overviewDirty = false;
  }

  draw() {
    const ctx = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    if (!W || !H) return;
    ctx.clearRect(0, 0, W, H);
    const { mainH, ovY, ovH } = this.layout();
    const mid = mainH / 2;
    const pos = this.position();
    const dpr = this.dpr;

    ctx.fillStyle = this.colors.grid;
    ctx.fillRect(0, Math.round(mid), W, Math.max(1, Math.round(dpr)));

    const p = this.peaks;
    if (p && this.duration > 0) {
      const pxPerSec = W / WINDOW_SEC;
      const bucketsPerPx = this.bps / pxPerSec;
      const buckets = p.length / 2;
      const barW = Math.max(1, Math.round(2 * dpr));
      const step = barW + Math.max(1, Math.round(dpr));
      const centre = W / 2;
      for (let x = 0; x < W; x += step) {
        const t = pos + (x - centre) / pxPerSec;
        if (t < 0 || t > this.duration) continue;
        const b0 = Math.floor(t * this.bps);
        const b1 = Math.min(buckets, b0 + Math.max(1, Math.ceil(bucketsPerPx * step)));
        let lo = 0;
        let hi = 0;
        for (let b = b0; b < b1; b++) {
          const l = p[b * 2];
          const h = p[b * 2 + 1];
          if (l < lo) lo = l;
          if (h > hi) hi = h;
        }
        const y0 = mid - hi * this.scale * (mid - 2);
        const y1 = mid - lo * this.scale * (mid - 2);
        ctx.fillStyle = x < centre ? this.colors.played : this.colors.wave;
        ctx.fillRect(x, y0, barW, Math.max(dpr, y1 - y0));
      }

      const cueX = centre + (this.cueAt - pos) * pxPerSec;
      if (cueX >= 0 && cueX <= W) {
        ctx.fillStyle = this.colors.cue;
        ctx.fillRect(Math.round(cueX), 0, Math.max(1, Math.round(1.5 * dpr)), mainH);
      }

      if (this.overviewDirty) this.buildOverview();
      if (this.overview) ctx.drawImage(this.overview, 0, ovY);
      const px = (pos / this.duration) * W;
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = this.colors.played;
      ctx.fillRect(0, ovY, px, ovH);
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = this.colors.playhead;
      ctx.fillRect(Math.round(px), ovY, Math.max(1, Math.round(dpr)), ovH);
    }

    ctx.fillStyle = this.colors.playhead;
    const phW = Math.max(2, Math.round(2 * dpr));
    ctx.fillRect(Math.round(W / 2 - phW / 2), 0, phW, mainH);
  }

}

/**
 * Convert a CSS-pixel click on the waveform to a track time (pure; used on the main thread).
 * @param {number} x @param {number} y @param {number} cssW @param {number} cssH
 * @param {number} position current position (s) @param {number} duration (s)
 */
export function timeAtPoint(x, y, cssW, cssH, position, duration) {
  const ovH = Math.max(14, cssH * 0.2);
  if (y >= cssH - ovH) return (x / cssW) * duration;
  return position + ((x - cssW / 2) * WINDOW_SEC) / cssW;
}
