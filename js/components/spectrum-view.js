// @ts-check
import { baseSheet, sheet } from './shared-styles.js';
import { app, telemetry } from '../app-context.js';

/**
 * <spectrum-view> — live master spectrum on <canvas> at 60 fps.
 * - One getByteFrequencyData() per frame into a pre-allocated Uint8Array; no per-frame allocations.
 * - 1024 bins grouped into 64 log-spaced bars (32 when the device is struggling).
 * - Backing store sized via ResizeObserver at 1x (hard-edged bars); no layout reads in the loop.
 * - Pauses when the tab is hidden; prefers-reduced-motion shows a 10 fps level meter instead.
 * - Owns its rAF loop: started in connectedCallback, stopped in disconnectedCallback.
 */

const specSheet = sheet(`
  :host { display: grid; grid-template-rows: 1fr auto; gap: var(--space-1); min-block-size: 0; }
  canvas { display: block; inline-size: 100%; block-size: 100%; min-block-size: 0; image-rendering: pixelated; }
  .scale {
    display: flex; justify-content: space-between; padding-inline: 2px;
    font-size: var(--text-xs); color: var(--color-text-subdued); font-variant-numeric: tabular-nums;
  }
`);

const F_MIN = 30;
const F_MAX = 16000;
const LABELS = [60, 250, 1000, 4000, 12000];

export class SpectrumView extends HTMLElement {
  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    root.adoptedStyleSheets = [baseSheet, specSheet];
    root.innerHTML = `<canvas role="img" aria-label="Live frequency spectrum of the master output. Levels are shown as text in the status bar."></canvas>
      <div class="scale" aria-hidden="true"></div>`;
    this.canvas = /** @type {HTMLCanvasElement} */ (root.querySelector('canvas'));
    this.ctx = /** @type {CanvasRenderingContext2D} */ (this.canvas.getContext('2d'));
    this.$scale = /** @type {HTMLElement} */ (root.querySelector('.scale'));
    this.data = new Uint8Array(1024);
    this.bars = 64;
    this.edges = new Uint16Array(65);
    this.levels = new Float32Array(64);
    this.caps = new Float32Array(64);
    this.capVel = new Float32Array(64);
    this.frame = 0;
    this.last = 0;
    this.slowFrames = 0;
    this.idleFrames = 0;
    this.reduced = false;
    /** @type {CanvasGradient | string} */
    this.fill = '#1db954';
    this.capColor = '#fff';
    this.gridColor = '#333';
    /** @type {AbortController | null} */
    this.ac = null;
    this.loop = this.loop.bind(this);
  }

  connectedCallback() {
    this.ac = new AbortController();
    const signal = this.ac.signal;
    const store = /** @type {any} */ (app.store);
    this.data = new Uint8Array(telemetry.binCount);
    this.setBarCount(64);

    const ro = new ResizeObserver((entries) => {
      const cr = entries[0].contentRect;
      // Bars are hard-edged blocks, so draw at half resolution and let CSS scale it up
      // (pixelated). A quarter of the pixels to upload each frame: the main cost on laptop GPUs.
      const dpr = 0.5;
      this.canvas.width = Math.max(1, Math.round(cr.width * dpr));
      this.canvas.height = Math.max(1, Math.round(cr.height * dpr));
      this.refreshColors();
      this.drawFrame(false);
    });
    ro.observe(this.canvas);
    signal.addEventListener('abort', () => ro.disconnect());

    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    this.reduced = mq.matches;
    mq.addEventListener('change', () => {
      this.reduced = mq.matches;
      this.kick();
    }, { signal });

    const mo = new MutationObserver(() => this.refreshColors());
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    signal.addEventListener('abort', () => mo.disconnect());
    for (const q of ['(prefers-color-scheme: dark)', '(prefers-contrast: more)']) {
      matchMedia(q).addEventListener('change', () => this.refreshColors(), { signal });
    }

    const offs = [store.subscribe('decks.A.playing', () => this.kick()), store.subscribe('decks.B.playing', () => this.kick())];
    signal.addEventListener('abort', () => offs.forEach((f) => f()));
    document.addEventListener('visibilitychange', () => (document.hidden ? this.stop() : this.kick()), { signal });

    this.$scale.replaceChildren(
      ...LABELS.map((f) => {
        const s = document.createElement('span');
        s.textContent = f >= 1000 ? `${f / 1000}k` : String(f);
        return s;
      }),
    );
    this.kick();
  }

  disconnectedCallback() {
    this.ac?.abort();
    this.ac = null;
    this.stop();
  }

  /** @param {number} n */
  setBarCount(n) {
    this.bars = n;
    const nyquist = telemetry.sampleRate / 2;
    const bins = this.data.length;
    const fMax = Math.min(F_MAX, nyquist);
    for (let i = 0; i <= n; i++) {
      const f = F_MIN * Math.pow(fMax / F_MIN, i / n);
      this.edges[i] = Math.min(bins - 1, Math.round((f / nyquist) * bins));
    }
    for (let i = 1; i <= n; i++) if (this.edges[i] <= this.edges[i - 1]) this.edges[i] = this.edges[i - 1] + 1;
    this.levels.fill(0);
    this.caps.fill(0);
  }

  refreshColors() {
    const cs = getComputedStyle(this);
    const accent = cs.getPropertyValue('--color-accent').trim();
    const top = cs.getPropertyValue('--color-spectrum-top').trim() || accent;
    const g = this.ctx.createLinearGradient(0, this.canvas.height, 0, 0);
    g.addColorStop(0, accent);
    g.addColorStop(1, top);
    this.fill = g;
    this.capColor = cs.getPropertyValue('--color-text-base').trim();
    this.gridColor = cs.getPropertyValue('--color-border').trim();
    this.drawFrame(false);
  }

  get anyPlaying() {
    const s = /** @type {any} */ (app.store).state;
    return s.decks.A.playing || s.decks.B.playing;
  }

  /** Start the loop if needed. */
  kick() {
    if (document.hidden || this.frame || !this.isConnected) return;
    this.idleFrames = 0;
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.loop);
  }

  stop() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  /** @param {number} t */
  loop(t) {
    this.frame = 0;
    const dt = t - this.last;
    if (this.reduced && dt < 100) {
      // 10 fps static meter when reduced motion is requested.
      this.frame = requestAnimationFrame(this.loop);
      return;
    }
    this.last = t;
    // Frame-time log for the FPS evidence + adaptive bar count.
    telemetry.frameTimes[telemetry.frameIndex] = dt;
    telemetry.frameIndex = (telemetry.frameIndex + 1) % telemetry.frameTimes.length;
    telemetry.frameCount++;
    if (!this.reduced) {
      this.slowFrames = dt > 16.7 * 1.15 ? this.slowFrames + 1 : 0;
      if (this.slowFrames >= 30 && this.bars > 32) {
        this.setBarCount(32);
        this.slowFrames = 0;
      }
    }
    const active = this.drawFrame(true);
    if (this.anyPlaying || active) this.frame = requestAnimationFrame(this.loop);
  }

  /**
   * @param {boolean} read whether to read fresh analyser data
   * @returns {boolean} true while anything is still visible/decaying
   */
  drawFrame(read) {
    const ctx = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    if (!W || !H) return false;
    if (read) telemetry.getFrequencyData(this.data);
    else if (!this.anyPlaying) this.data.fill(0);
    ctx.clearRect(0, 0, W, H);

    ctx.fillStyle = this.gridColor;
    for (let i = 1; i < 4; i++) ctx.fillRect(0, Math.round((H * i) / 4), W, 1);

    if (this.reduced) return this.drawMeter(W, H);

    const n = this.bars;
    const gap = Math.max(1, Math.round(W / n / 5));
    const bw = (W - gap * (n - 1)) / n;
    let alive = false;
    ctx.fillStyle = this.fill;
    for (let i = 0; i < n; i++) {
      const a = this.edges[i];
      const b = this.edges[i + 1];
      let max = 0;
      for (let k = a; k < b; k++) if (this.data[k] > max) max = this.data[k];
      const v = max / 255;
      // Fast attack, smooth release
      const lv = v > this.levels[i] ? v : this.levels[i] * 0.86 + v * 0.14;
      this.levels[i] = lv;
      if (lv > this.caps[i]) {
        this.caps[i] = lv;
        this.capVel[i] = 0;
      } else {
        this.capVel[i] += 0.0009;
        this.caps[i] = Math.max(0, this.caps[i] - this.capVel[i]);
      }
      if (lv > 0.004 || this.caps[i] > 0.004) alive = true;
      const h = Math.max(0, lv * (H - 6));
      const x = i * (bw + gap);
      ctx.fillRect(x, H - h, bw, h);
    }
    ctx.fillStyle = this.capColor;
    for (let i = 0; i < n; i++) {
      if (this.caps[i] < 0.01) continue;
      ctx.fillRect(i * (bw + gap), H - this.caps[i] * (H - 6) - 2, bw, 1);
    }
    return alive;
  }

  /** Static level meter (reduced motion). @param {number} W @param {number} H */
  drawMeter(W, H) {
    let sum = 0;
    for (let i = 0; i < this.data.length; i++) sum += this.data[i];
    const v = sum / this.data.length / 160;
    const h = Math.round(H * 0.3);
    this.ctx.fillStyle = this.fill;
    this.ctx.fillRect(0, (H - h) / 2, Math.min(1, v) * W, h);
    return v > 0.004;
  }
}

customElements.define('spectrum-view', SpectrumView);
