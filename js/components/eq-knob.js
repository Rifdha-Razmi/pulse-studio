// @ts-check
import { baseSheet, sheet } from './shared-styles.js';
import { dbText } from '../util/announce.js';

/**
 * <eq-knob> — rotary control with slider semantics (role="slider").
 * Keyboard: arrows ±1 step, Shift+arrows ±10, Home/End, Enter resets.
 * Pointer: vertical drag (one transaction), or click on the ring to jump (no drag needed).
 * Double-click resets. Form-associated through ElementInternals.
 *
 * Emits `knob-change` { value, phase: "start" | "move" | "end" | "step" } (bubbles, composed).
 * Attributes: name (accessible name), label, min, max, step, value, default, unit ("db" | "percent"), tone ("a" | "b"), size ("s" | "m").
 */

const SWEEP = 270;
const START = 135;
const R = 40;

const knobSheet = sheet(`
  :host {
    --tone: var(--color-accent);
    --size: 58px;
    display: inline-grid; justify-items: center; gap: var(--space-1);
    min-inline-size: var(--size); outline: none; user-select: none; -webkit-user-select: none;
  }
  :host([tone="a"]) { --tone: var(--color-deck-a); }
  :host([tone="b"]) { --tone: var(--color-deck-b); }
  :host([size="s"]) { --size: 46px; }
  :host([size="l"]) { --size: 72px; }
  .label {
    font-size: var(--text-xs); font-weight: 700; letter-spacing: .1em; text-transform: uppercase;
    color: var(--color-text-subdued);
  }
  .dial {
    position: relative; inline-size: var(--size); block-size: var(--size);
    border-radius: 50%; cursor: ns-resize; touch-action: none;
  }
  :host(:focus-visible) .dial { outline: 3px solid var(--color-focus); outline-offset: 3px; }
  svg { display: block; inline-size: 100%; block-size: 100%; overflow: visible; }
  .track { fill: none; stroke: var(--color-knob-track); stroke-width: 7; stroke-linecap: round; }
  .fill {
    fill: none; stroke: var(--tone); stroke-width: 7; stroke-linecap: round;
    filter: drop-shadow(0 0 4px color-mix(in oklch, var(--tone) 55%, transparent));
  }
  .cap { fill: var(--color-knob-cap); stroke: var(--color-border-strong); stroke-width: 1; }
  .cap-shine { fill: var(--color-knob-shine); }
  .pointer { stroke: var(--color-text-base); stroke-width: 5; stroke-linecap: round; }
  output {
    font-size: var(--text-s); font-weight: 650; font-variant-numeric: tabular-nums;
    color: var(--color-text-base); min-inline-size: 5ch; text-align: center;
  }
  :host([data-active]) .fill { stroke-width: 8; }
`);

/** @param {number} a degrees */
const pt = (a, r = R) => {
  const rad = (a * Math.PI) / 180;
  return [50 + r * Math.cos(rad), 50 + r * Math.sin(rad)];
};

/** @param {number} a0 @param {number} a1 */
function arc(a0, a1) {
  if (Math.abs(a1 - a0) < 0.01) return '';
  const [lo, hi] = a0 < a1 ? [a0, a1] : [a1, a0];
  const [x0, y0] = pt(lo);
  const [x1, y1] = pt(hi);
  const large = hi - lo > 180 ? 1 : 0;
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${R} ${R} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

export class EqKnob extends HTMLElement {
  static formAssociated = true;
  static observedAttributes = ['value', 'min', 'max', 'name', 'label'];

  constructor() {
    super();
    this.internals = this.attachInternals();
    const root = this.attachShadow({ mode: 'open' });
    root.adoptedStyleSheets = [baseSheet, knobSheet];
    root.innerHTML = `
      <span class="label" part="label" aria-hidden="true"></span>
      <div class="dial" part="dial">
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <path class="track" d="${arc(START, START + SWEEP)}"/>
          <path class="fill"/>
          <circle class="cap" cx="50" cy="50" r="29"/>
          <circle class="cap-shine" cx="46" cy="44" r="16"/>
          <line class="pointer" x1="50" y1="50" x2="50" y2="26"/>
        </svg>
      </div>
      <output part="value" aria-hidden="true"></output>`;
    this.$label = /** @type {HTMLElement} */ (root.querySelector('.label'));
    this.$dial = /** @type {HTMLElement} */ (root.querySelector('.dial'));
    this.$fill = /** @type {SVGPathElement} */ (root.querySelector('.fill'));
    this.$pointer = /** @type {SVGLineElement} */ (root.querySelector('.pointer'));
    this.$out = /** @type {HTMLOutputElement} */ (root.querySelector('output'));
    this._value = 0;
    /** @type {AbortController | null} */
    this.ac = null;
    this.raf = 0;
  }

  get min() {
    return Number(this.getAttribute('min') ?? -12);
  }
  get max() {
    return Number(this.getAttribute('max') ?? 12);
  }
  get step() {
    return Number(this.getAttribute('step') ?? 1);
  }
  get defaultValue() {
    return Number(this.getAttribute('default') ?? 0);
  }
  get unit() {
    return this.getAttribute('unit') ?? 'db';
  }
  get value() {
    return this._value;
  }
  /** Set from the store; renders without emitting events. */
  set value(v) {
    const n = this.clampSnap(Number(v));
    if (n === this._value && this.hasAttribute('aria-valuenow')) return;
    this._value = n;
    this.render();
  }

  /** @param {number} v */
  clampSnap(v) {
    const s = this.step;
    const snapped = Math.round(v / s) * s;
    return Math.round(Math.min(this.max, Math.max(this.min, snapped)) * 100) / 100;
  }

  /** @param {number} v */
  format(v) {
    if (this.unit === 'percent') return `${Math.round(v)}%`;
    const s = v > 0 ? '+' : v < 0 ? '−' : '';
    return `${s}${Math.abs(v)} dB`;
  }

  /** @param {number} v */
  spoken(v) {
    return this.unit === 'percent' ? `${Math.round(v)} percent` : dbText(v);
  }

  connectedCallback() {
    this.ac = new AbortController();
    const signal = this.ac.signal;
    this.setAttribute('role', 'slider');
    if (!this.hasAttribute('tabindex')) this.tabIndex = 0;
    this.setAttribute('aria-valuemin', String(this.min));
    this.setAttribute('aria-valuemax', String(this.max));
    if (this.hasAttribute('value')) this._value = this.clampSnap(Number(this.getAttribute('value')));
    this.addEventListener('keydown', (e) => this.onKey(e), { signal });
    this.$dial.addEventListener('pointerdown', (e) => this.onPointerDown(e), { signal });
    this.$dial.addEventListener('dblclick', () => this.commit(this.defaultValue, 'step'), { signal });
    this.render();
  }

  disconnectedCallback() {
    this.ac?.abort();
    this.ac = null;
    cancelAnimationFrame(this.raf);
  }

  attributeChangedCallback(/** @type {string} */ name) {
    if (name === 'value' && this.hasAttribute('value')) this.value = Number(this.getAttribute('value'));
    else if (this.isConnected) this.render();
  }

  render() {
    const v = this._value;
    const t = (v - this.min) / (this.max - this.min || 1);
    const angle = START + SWEEP * t;
    const zero = Math.min(this.max, Math.max(this.min, this.unit === 'percent' ? this.min : 0));
    const zeroAngle = START + (SWEEP * (zero - this.min)) / (this.max - this.min || 1);
    this.$fill.setAttribute('d', arc(zeroAngle, angle));
    const [x, y] = pt(angle, 24);
    this.$pointer.setAttribute('x2', x.toFixed(2));
    this.$pointer.setAttribute('y2', y.toFixed(2));
    this.$out.textContent = this.format(v);
    this.$label.textContent = this.getAttribute('label') ?? '';
    this.setAttribute('aria-valuenow', String(v));
    this.setAttribute('aria-valuetext', this.spoken(v));
    const name = this.getAttribute('name');
    if (name) this.setAttribute('aria-label', name);
    this.internals.setFormValue(String(v));
  }

  /** @param {number} v @param {'start'|'move'|'end'|'step'} phase */
  commit(v, phase) {
    const n = this.clampSnap(v);
    const changed = n !== this._value;
    this._value = n;
    this.render();
    if (changed || phase === 'start' || phase === 'end') {
      this.dispatchEvent(new CustomEvent('knob-change', { detail: { value: n, phase }, bubbles: true, composed: true }));
    }
  }

  /** @param {KeyboardEvent} e */
  onKey(e) {
    const big = e.shiftKey ? 10 : 1;
    const s = this.step * big;
    /** @type {number | null} */
    let next = null;
    switch (e.key) {
      case 'ArrowUp':
      case 'ArrowRight':
        next = this._value + s;
        break;
      case 'ArrowDown':
      case 'ArrowLeft':
        next = this._value - s;
        break;
      case 'PageUp':
        next = this._value + this.step * 10;
        break;
      case 'PageDown':
        next = this._value - this.step * 10;
        break;
      case 'Home':
        next = this.min;
        break;
      case 'End':
        next = this.max;
        break;
      case 'Enter':
        next = this.defaultValue;
        break;
      default:
        return;
    }
    e.preventDefault();
    e.stopPropagation();
    this.commit(next, 'step');
  }

  /** @param {PointerEvent} e */
  onPointerDown(e) {
    if (e.button !== 0) return;
    e.preventDefault();
    this.focus();
    const dial = this.$dial;
    dial.setPointerCapture(e.pointerId);
    const startY = e.clientY;
    const startX = e.clientX;
    const startV = this._value;
    const range = this.max - this.min;
    let moved = false;
    let lastY = startY;
    let shift = e.shiftKey;
    this.toggleAttribute('data-active', true);
    this.commit(startV, 'start');

    const onMove = (/** @type {PointerEvent} */ ev) => {
      lastY = ev.clientY;
      shift = ev.shiftKey;
      if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 3) return;
      moved = true;
      if (this.raf) return;
      this.raf = requestAnimationFrame(() => {
        this.raf = 0;
        const px = shift ? 600 : 160;
        this.commit(startV + ((startY - lastY) / px) * range, 'move');
      });
    };
    const onUp = (/** @type {PointerEvent} */ ev) => {
      dial.removeEventListener('pointermove', onMove);
      dial.removeEventListener('pointerup', onUp);
      dial.removeEventListener('pointercancel', onUp);
      cancelAnimationFrame(this.raf);
      this.raf = 0;
      this.removeAttribute('data-active');
      if (!moved) this.jumpToPointer(ev);
      this.commit(this._value, 'end');
    };
    dial.addEventListener('pointermove', onMove);
    dial.addEventListener('pointerup', onUp);
    dial.addEventListener('pointercancel', onUp);
  }

  /** Single-pointer alternative to dragging: click on the ring to set that value. @param {PointerEvent} e */
  jumpToPointer(e) {
    const rect = this.$dial.getBoundingClientRect();
    const dx = e.clientX - (rect.left + rect.width / 2);
    const dy = e.clientY - (rect.top + rect.height / 2);
    if (Math.hypot(dx, dy) < rect.width * 0.3) return; // centre click: no jump
    let a = (Math.atan2(dy, dx) * 180) / Math.PI;
    if (a < 0) a += 360;
    let rel = a - START;
    if (rel < 0) rel += 360;
    if (rel > SWEEP) rel = rel > SWEEP + (360 - SWEEP) / 2 ? 0 : SWEEP;
    this.commit(this.min + (rel / SWEEP) * (this.max - this.min), 'move');
  }
}

customElements.define('eq-knob', EqKnob);
