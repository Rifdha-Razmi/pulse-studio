// @ts-check
import { baseSheet, sheet } from './shared-styles.js';
import { app, peaks as peakStore, telemetry } from '../app-context.js';
import { WaveformRenderer, timeAtPoint } from '../render/waveform-renderer.js';
import { spokenTime, clockTime } from '../util/announce.js';

/**
 * <waveform-view deck="A"> — scrolling waveform with playhead.
 * Rendered with OffscreenCanvas in a Worker where supported, else on the main thread.
 * The element is a position slider: click to seek, arrows ±1 s (Shift ±10 s), Home/End.
 * Emits `deck-seek` { deck, time }.
 */

const waveSheet = sheet(`
  :host { display: block; position: relative; outline: none; border-radius: var(--radius-m); }
  :host(:focus-visible) { outline: 3px solid var(--color-focus); outline-offset: 3px; }
  canvas { display: block; inline-size: 100%; block-size: 100%; cursor: pointer; }
  .empty {
    position: absolute; inset: 0; display: grid; place-items: center; text-align: center;
    color: var(--color-text-subdued); font-size: var(--text-s); pointer-events: none;
  }
`);

const offscreenOK = () =>
  typeof OffscreenCanvas !== 'undefined' && 'transferControlToOffscreen' in HTMLCanvasElement.prototype;

export class WaveformView extends HTMLElement {
  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    root.adoptedStyleSheets = [baseSheet, waveSheet];
    root.innerHTML = `<canvas aria-hidden="true"></canvas><div class="empty" part="empty"></div>`;
    this.$empty = /** @type {HTMLElement} */ (root.querySelector('.empty'));
    /** @type {Worker | null} */
    this.worker = null;
    /** @type {WaveformRenderer | null} */
    this.renderer = null;
    /** @type {AbortController | null} */
    this.ac = null;
    this.size = { w: 0, h: 0 };
    this.syncTimer = 0;
    this.hash = '';
  }

  get deck() {
    return /** @type {'A'|'B'} */ (this.getAttribute('deck') ?? 'A');
  }

  connectedCallback() {
    this.ac = new AbortController();
    const signal = this.ac.signal;
    const store = /** @type {any} */ (app.store);
    const deck = this.deck;
    this.setAttribute('role', 'slider');
    this.setAttribute('aria-label', `Deck ${deck} position`);
    this.setAttribute('aria-valuemin', '0');
    if (!this.hasAttribute('tabindex')) this.tabIndex = 0;

    // Fresh canvas each connection (a transferred canvas can't be reused).
    const old = /** @type {HTMLCanvasElement} */ (this.shadowRoot?.querySelector('canvas'));
    const canvas = /** @type {HTMLCanvasElement} */ (old.cloneNode());
    old.replaceWith(canvas);
    this.canvas = canvas;

    const rect = { w: Math.max(1, this.clientWidth), h: Math.max(1, this.clientHeight) };
    this.size = rect;
    const dpr = devicePixelRatio || 1;
    if (offscreenOK()) {
      const off = canvas.transferControlToOffscreen();
      this.worker = new Worker(new URL('../workers/waveform.worker.js', import.meta.url), { type: 'module' });
      this.worker.postMessage({ type: 'INIT', canvas: off, colors: this.colors(), width: rect.w, height: rect.h, dpr }, [off]);
    } else {
      this.renderer = new WaveformRenderer(canvas);
      this.renderer.setColors(this.colors());
      this.renderer.setSize(rect.w, rect.h, dpr);
    }

    const ro = new ResizeObserver((entries) => {
      const cr = entries[0].contentRect;
      this.size = { w: cr.width, h: cr.height };
      this.send({ type: 'RESIZE', width: cr.width, height: cr.height, dpr: devicePixelRatio || 1 });
    });
    ro.observe(this);
    signal.addEventListener('abort', () => ro.disconnect());

    const offs = [
      store.subscribe(`decks.${deck}.track`, () => this.syncPeaks()),
      store.subscribe(`decks.${deck}.status`, () => this.syncPeaks()),
      store.subscribe(`decks.${deck}.cueAt`, (v) => this.send({ type: 'CUE', cueAt: v })),
    ];
    signal.addEventListener('abort', () => offs.forEach((f) => f()));

    const onTransport = (/** @type {'A'|'B'} */ d) => d === deck && this.syncTransport();
    telemetry.transportListeners.add(onTransport);
    signal.addEventListener('abort', () => telemetry.transportListeners.delete(onTransport));

    const mo = new MutationObserver(() => this.send({ type: 'COLORS', colors: this.colors() }));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    signal.addEventListener('abort', () => mo.disconnect());
    for (const q of ['(prefers-color-scheme: dark)', '(prefers-contrast: more)']) {
      matchMedia(q).addEventListener('change', () => this.send({ type: 'COLORS', colors: this.colors() }), { signal });
    }

    this.addEventListener('keydown', (e) => this.onKey(e), { signal });
    canvas.addEventListener('click', (e) => this.onClick(e), { signal });
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden) this.send({ type: 'PAUSE' });
        else this.syncTransport();
      },
      { signal },
    );

    this.syncPeaks();
    this.syncTransport();
    this.send({ type: 'CUE', cueAt: store.state.decks[deck].cueAt });
  }

  disconnectedCallback() {
    this.ac?.abort();
    this.ac = null;
    clearInterval(this.syncTimer);
    this.worker?.terminate();
    this.worker = null;
    this.renderer?.stop();
    this.renderer = null;
  }

  /** @param {any} msg @param {Transferable[]} [transfer] */
  send(msg, transfer = []) {
    if (this.worker) {
      this.worker.postMessage(msg, transfer);
      return;
    }
    const r = this.renderer;
    if (!r) return;
    switch (msg.type) {
      case 'RESIZE':
        r.setSize(msg.width, msg.height, msg.dpr);
        break;
      case 'PEAKS':
        r.setPeaks(msg.peaks, msg.bucketsPerSec, msg.duration);
        break;
      case 'CLEAR':
        r.setPeaks(null, 150, 0);
        break;
      case 'TRANSPORT':
        r.setTransport(msg.transport);
        break;
      case 'CUE':
        r.setCue(msg.cueAt);
        break;
      case 'COLORS':
        r.setColors(msg.colors);
        break;
      case 'PAUSE':
        r.stop();
        break;
    }
  }

  colors() {
    const cs = getComputedStyle(this);
    const v = (/** @type {string} */ n) => cs.getPropertyValue(n).trim();
    const tone = v(this.deck === 'A' ? '--color-deck-a' : '--color-deck-b');
    return {
      wave: tone,
      played: v('--color-wave-played'),
      playhead: v('--color-text-base'),
      cue: v('--color-warning'),
      grid: v('--color-border'),
      dim: v('--color-wave-dim'),
    };
  }

  syncPeaks() {
    const store = /** @type {any} */ (app.store);
    const d = store.state.decks[this.deck];
    const data = peakStore.get(this.deck);
    if (d.status === 'ready' && data && d.track) {
      if (data.hash !== this.hash) {
        this.hash = data.hash;
        // Copy so the deck keeps its own peaks for later re-mounts; transfer the copy.
        const copy = data.peaks.slice();
        this.send({ type: 'PEAKS', peaks: copy, bucketsPerSec: data.bucketsPerSec, duration: d.track.duration }, [copy.buffer]);
      }
      this.$empty.textContent = '';
      this.setAttribute('aria-valuemax', String(Math.round(d.track.duration)));
      this.removeAttribute('aria-disabled');
    } else {
      if (this.hash) this.send({ type: 'CLEAR' });
      this.hash = '';
      this.$empty.textContent = d.status === 'loading' ? 'Analysing waveform…' : '';
      this.setAttribute('aria-disabled', 'true');
      this.setAttribute('aria-valuemax', '0');
    }
    this.updateAria();
  }

  syncTransport() {
    const t = telemetry.getTransport(this.deck);
    this.send({ type: 'TRANSPORT', transport: t });
    clearInterval(this.syncTimer);
    // Re-sync now and then so worker extrapolation never drifts.
    if (t.playing) this.syncTimer = window.setInterval(() => this.send({ type: 'TRANSPORT', transport: telemetry.getTransport(this.deck) }), 1000);
    this.updateAria();
  }

  updateAria() {
    const store = /** @type {any} */ (app.store);
    const d = store.state.decks[this.deck];
    const pos = telemetry.getPosition(this.deck);
    const dur = d.track?.duration ?? 0;
    this.setAttribute('aria-valuenow', String(Math.round(pos)));
    this.setAttribute('aria-valuetext', dur ? `${spokenTime(pos)} of ${spokenTime(dur)}` : 'No track loaded');
    this.title = dur ? `${clockTime(pos)} / ${clockTime(dur)} — click to seek` : '';
  }

  /** @param {number} time */
  seek(time) {
    const store = /** @type {any} */ (app.store);
    const dur = store.state.decks[this.deck].track?.duration ?? 0;
    if (!dur) return;
    const t = Math.min(dur, Math.max(0, time));
    this.dispatchEvent(new CustomEvent('deck-seek', { detail: { deck: this.deck, time: t }, bubbles: true, composed: true }));
    this.updateAria();
  }

  /** @param {MouseEvent} e */
  onClick(e) {
    const rect = /** @type {HTMLCanvasElement} */ (this.canvas).getBoundingClientRect();
    const store = /** @type {any} */ (app.store);
    const dur = store.state.decks[this.deck].track?.duration ?? 0;
    const t = timeAtPoint(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height, telemetry.getPosition(this.deck), dur);
    this.seek(t);
  }

  /** @param {KeyboardEvent} e */
  onKey(e) {
    const pos = telemetry.getPosition(this.deck);
    const s = e.shiftKey ? 10 : 1;
    const store = /** @type {any} */ (app.store);
    const dur = store.state.decks[this.deck].track?.duration ?? 0;
    /** @type {number | null} */
    let t = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') t = pos + s;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') t = pos - s;
    else if (e.key === 'Home') t = 0;
    else if (e.key === 'End') t = dur;
    else if (e.key === 'PageUp') t = pos + 10;
    else if (e.key === 'PageDown') t = pos - 10;
    if (t === null) return;
    e.preventDefault();
    e.stopPropagation();
    this.seek(t);
  }
}

customElements.define('waveform-view', WaveformView);
