// @ts-check
import { baseSheet, sheet } from './shared-styles.js';
import { telemetry } from '../app-context.js';

/**
 * <level-meter> — master peak meter fed by the AudioWorklet (~30 Hz).
 * Turns the warning colour above −1 dBFS and shows "CLIP" as text (never colour alone).
 * Uses the registered --level custom property so bars transition smoothly.
 */

const FLOOR = -48;
const meterSheet = sheet(`
  :host { display: grid; grid-template-rows: auto 1fr auto; justify-items: center; gap: var(--space-1); }
  .clip {
    font-size: var(--text-xs); font-weight: 800; letter-spacing: .08em; padding: 1px 6px;
    border-radius: var(--radius-s); color: var(--color-text-subdued); border: 1px solid var(--color-border);
  }
  :host([data-clip]) .clip { background: var(--color-warning); color: var(--color-on-warning); border-color: transparent; }
  .bars { display: flex; gap: 4px; block-size: 100%; min-block-size: 96px; }
  .bar {
    --level: 0;
    position: relative; inline-size: 10px; border-radius: 3px; overflow: hidden;
    background: linear-gradient(to top, var(--color-accent) 0 70%, var(--color-warning) 88%, var(--color-negative));
  }
  /* Unlit part of the bar. --level (registered with @property) sets a transform, and transform
     transitions run on the compositor, so the meter moves smoothly without main-thread work. */
  .bar::before {
    content: ''; position: absolute; inset: 0; background: var(--color-knob-track);
    transform-origin: top; transform: scaleY(calc(1 - var(--level)));
    transition: transform 70ms linear;
  }
  /* Peak-hold line. Moved with a transform (not inset), so it never causes layout or layout shifts. */
  .bar::after {
    content: ''; position: absolute; inset: 0; opacity: .8;
    background: linear-gradient(var(--color-text-base) 0 2px, transparent 2px);
    transform: translateY(calc((1 - var(--hold, 0)) * (100% - 2px)));
  }
  .db { font-size: var(--text-xs); font-variant-numeric: tabular-nums; color: var(--color-text-subdued); min-inline-size: 6ch; text-align: center; }
`);

/** @param {number} db */
const norm = (db) => (Number.isFinite(db) ? Math.max(0, Math.min(1, (db - FLOOR) / -FLOOR)) : 0);

export class LevelMeter extends HTMLElement {
  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    root.adoptedStyleSheets = [baseSheet, meterSheet];
    root.innerHTML = `
      <span class="clip" part="clip">CLIP</span>
      <div class="bars" aria-hidden="true"><div class="bar l"></div><div class="bar r"></div></div>
      <span class="db" aria-hidden="true">−∞</span>`;
    this.$l = /** @type {HTMLElement} */ (root.querySelector('.l'));
    this.$r = /** @type {HTMLElement} */ (root.querySelector('.r'));
    this.$db = /** @type {HTMLElement} */ (root.querySelector('.db'));
    this.$clip = /** @type {HTMLElement} */ (root.querySelector('.clip'));
    this.hold = [0, 0];
    this.holdAt = [0, 0];
    this.clipUntil = 0;
    this.textAt = 0;
    this.onLevels = this.onLevels.bind(this);
  }

  connectedCallback() {
    this.setAttribute('role', 'img');
    this.setAttribute('aria-label', 'Master peak meter. Numeric level in the status bar.');
    this.$clip.setAttribute('aria-hidden', 'true');
    telemetry.levelListeners.add(this.onLevels);
  }

  disconnectedCallback() {
    telemetry.levelListeners.delete(this.onLevels);
  }

  onLevels() {
    const lv = telemetry.levels;
    const now = performance.now();
    const vals = [norm(lv.peakL), norm(lv.peakR)];
    const els = [this.$l, this.$r];
    for (let i = 0; i < 2; i++) {
      els[i].style.setProperty('--level', vals[i].toFixed(3));
      if (vals[i] >= this.hold[i] || now - this.holdAt[i] > 1200) {
        this.hold[i] = vals[i];
        this.holdAt[i] = now;
      }
      els[i].style.setProperty('--hold', this.hold[i].toFixed(3));
    }
    const peak = Math.max(lv.peakL, lv.peakR);
    if (peak > -1) this.clipUntil = now + 1500;
    const clipping = now < this.clipUntil;
    if (clipping !== this.hasAttribute('data-clip')) {
      this.toggleAttribute('data-clip', clipping);
      this.dispatchEvent(new CustomEvent('meter-clip', { detail: { clipping }, bubbles: true, composed: true }));
    }
    if (now - this.textAt > 120) {
      this.textAt = now;
      this.$db.textContent = Number.isFinite(peak) ? `${peak.toFixed(1)} dB` : '−∞';
    }
  }
}

customElements.define('level-meter', LevelMeter);
