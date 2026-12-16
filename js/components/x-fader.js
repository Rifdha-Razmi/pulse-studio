// @ts-check
import { baseSheet, sheet } from './shared-styles.js';

/**
 * <x-fader> — the crossfader. role="slider", value 0–100 (0 = Deck A, 100 = Deck B).
 * Keyboard: arrows ±1, Shift ±10, Home/End, Enter centres. Double-click centres.
 * Click anywhere on the track to jump (no drag required).
 * During a timed transition the thumb animates visually via animateTransition().
 *
 * Emits `fader-change` { value, phase } (bubbles, composed).
 */

const faderSheet = sheet(`
  :host { display: block; outline: none; user-select: none; -webkit-user-select: none; }
  .wrap { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: var(--space-3); }
  .end {
    display: grid; place-items: center; inline-size: 28px; block-size: 28px; border-radius: 50%;
    font-weight: 800; font-size: var(--text-s); color: var(--color-on-deck);
  }
  .end.a { background: var(--color-deck-a); }
  .end.b { background: var(--color-deck-b); }
  .track {
    position: relative; block-size: 44px; cursor: pointer; touch-action: none;
    border-radius: var(--radius-pill);
  }
  :host(:focus-visible) .track { outline: 3px solid var(--color-focus); outline-offset: 4px; }
  .rail {
    position: absolute; inset-inline: 0; inset-block-start: 50%; block-size: 8px; translate: 0 -50%;
    border-radius: var(--radius-pill);
    background: linear-gradient(90deg, var(--color-deck-a), var(--color-knob-track) 42%, var(--color-knob-track) 58%, var(--color-deck-b));
    box-shadow: inset 0 1px 2px oklch(0% 0 0 / .4);
  }
  .tick {
    position: absolute; inset-block: 8px; inset-inline-start: 50%; inline-size: 2px; translate: -1px 0;
    background: var(--color-text-subdued); border-radius: 1px; opacity: .6;
  }
  .thumb {
    position: absolute; inset-block-start: 50%; inset-inline-start: calc(var(--pos) * 1%);
    inline-size: 26px; block-size: 40px; translate: -50% -50%;
    border-radius: 7px; background: var(--color-fader-thumb);
    border: 2px solid var(--color-fader-edge);
    box-shadow: 0 4px 12px oklch(0% 0 0 / .35), inset 0 1px 0 oklch(100% 0 0 / .25);
  }
  .thumb::after {
    content: ''; position: absolute; inset-inline: 5px; inset-block-start: 50%; block-size: 3px; translate: 0 -50%;
    border-radius: 2px; background: var(--color-text-base);
  }
  :host([data-transition]) .thumb { box-shadow: 0 0 0 3px color-mix(in oklch, var(--color-accent) 45%, transparent), 0 4px 12px oklch(0% 0 0 / .35); }
`);

export class XFader extends HTMLElement {
  static formAssociated = true;

  constructor() {
    super();
    this.internals = this.attachInternals();
    const root = this.attachShadow({ mode: 'open' });
    root.adoptedStyleSheets = [baseSheet, faderSheet];
    root.innerHTML = `
      <div class="wrap">
        <span class="end a" aria-hidden="true">A</span>
        <div class="track" part="track">
          <div class="rail"></div><div class="tick"></div><div class="thumb" part="thumb"></div>
        </div>
        <span class="end b" aria-hidden="true">B</span>
      </div>`;
    this.$track = /** @type {HTMLElement} */ (root.querySelector('.track'));
    this._value = 50;
    this.anim = 0;
    /** @type {AbortController | null} */
    this.ac = null;
    this.raf = 0;
  }

  get value() {
    return this._value;
  }
  set value(v) {
    this._value = Math.round(Math.min(100, Math.max(0, Number(v))));
    this.render(this._value);
  }

  /** @param {number} v */
  static spoken(v) {
    if (v === 50) return 'centre, both decks equal';
    if (v === 0) return 'fully Deck A';
    if (v === 100) return 'fully Deck B';
    return `${v} percent toward Deck B`;
  }

  connectedCallback() {
    this.ac = new AbortController();
    const signal = this.ac.signal;
    this.setAttribute('role', 'slider');
    if (!this.hasAttribute('tabindex')) this.tabIndex = 0;
    this.setAttribute('aria-valuemin', '0');
    this.setAttribute('aria-valuemax', '100');
    this.setAttribute('aria-label', this.getAttribute('name') ?? 'Crossfader');
    this.addEventListener('keydown', (e) => this.onKey(e), { signal });
    this.$track.addEventListener('pointerdown', (e) => this.onPointerDown(e), { signal });
    this.$track.addEventListener('dblclick', () => this.commit(50, 'step'), { signal });
    this.render(this._value);
  }

  disconnectedCallback() {
    this.ac?.abort();
    cancelAnimationFrame(this.anim);
    cancelAnimationFrame(this.raf);
  }

  /** @param {number} visual position shown by the thumb */
  render(visual) {
    this.style.setProperty('--pos', String(visual));
    const v = this._value;
    this.setAttribute('aria-valuenow', String(v));
    this.setAttribute('aria-valuetext', XFader.spoken(v));
    this.internals.setFormValue(String(v));
  }

  /**
   * Animate the thumb for a timed transition. The audio itself is scheduled by the engine.
   * @param {{ from: number, to: number, durationSec: number, startedAt: number } | null} t
   */
  animateTransition(t) {
    cancelAnimationFrame(this.anim);
    if (!t) {
      this.removeAttribute('data-transition');
      this.render(this._value);
      return;
    }
    this.toggleAttribute('data-transition', true);
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const step = () => {
      const p = Math.min(1, (performance.now() - t.startedAt) / (t.durationSec * 1000));
      this.render(reduce ? t.to : t.from + (t.to - t.from) * p);
      if (p < 1) this.anim = requestAnimationFrame(step);
      else this.removeAttribute('data-transition');
    };
    step();
  }

  /** @param {number} v @param {'start'|'move'|'end'|'step'} phase */
  commit(v, phase) {
    const n = Math.round(Math.min(100, Math.max(0, v)));
    const changed = n !== this._value;
    this._value = n;
    cancelAnimationFrame(this.anim);
    this.removeAttribute('data-transition');
    this.render(n);
    if (changed || phase === 'start' || phase === 'end') {
      this.dispatchEvent(new CustomEvent('fader-change', { detail: { value: n, phase }, bubbles: true, composed: true }));
    }
  }

  /** @param {KeyboardEvent} e */
  onKey(e) {
    const s = e.shiftKey ? 10 : 1;
    /** @type {number | null} */
    let next = null;
    switch (e.key) {
      case 'ArrowRight':
      case 'ArrowUp':
        next = this._value + s;
        break;
      case 'ArrowLeft':
      case 'ArrowDown':
        next = this._value - s;
        break;
      case 'PageUp':
        next = this._value + 10;
        break;
      case 'PageDown':
        next = this._value - 10;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = 100;
        break;
      case 'Enter':
        next = 50;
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
    const track = this.$track;
    track.setPointerCapture(e.pointerId);
    const rect = track.getBoundingClientRect(); // read once per gesture, never per frame
    const toValue = (/** @type {number} */ x) => ((x - rect.left) / rect.width) * 100;
    let lastX = e.clientX;
    this.commit(this._value, 'start');
    this.commit(toValue(e.clientX), 'move');
    const onMove = (/** @type {PointerEvent} */ ev) => {
      lastX = ev.clientX;
      if (this.raf) return;
      this.raf = requestAnimationFrame(() => {
        this.raf = 0;
        this.commit(toValue(lastX), 'move');
      });
    };
    const onUp = () => {
      track.removeEventListener('pointermove', onMove);
      track.removeEventListener('pointerup', onUp);
      track.removeEventListener('pointercancel', onUp);
      cancelAnimationFrame(this.raf);
      this.raf = 0;
      this.commit(toValue(lastX), 'end');
    };
    track.addEventListener('pointermove', onMove);
    track.addEventListener('pointerup', onUp);
    track.addEventListener('pointercancel', onUp);
  }
}

customElements.define('x-fader', XFader);
