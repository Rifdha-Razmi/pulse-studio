// @ts-check
import { baseSheet, sheet, icon } from './shared-styles.js';
import { app } from '../app-context.js';
import { announce } from '../util/announce.js';
import { XFader } from './x-fader.js';
import './eq-knob.js';
import './level-meter.js';

/**
 * <mixer-strip> — tempo readout + Sync, master volume, peak meter, crossfader
 * and the cancellable timed-transition banner.
 */

const mixSheet = sheet(`
  :host { display: block; container-type: inline-size; container-name: mixer; }
  .strip {
    display: grid; gap: var(--space-4); align-content: start; block-size: 100%;
    padding: var(--space-4); border-radius: var(--radius-l);
    background: var(--color-bg-elevated); border: 1px solid var(--color-border); box-shadow: var(--shadow-panel);
  }
  h2 { margin: 0; font-size: var(--text-xs); font-weight: 800; letter-spacing: .14em; text-transform: uppercase; color: var(--color-text-subdued); text-align: center; }
  .tempo { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-2); text-align: center; }
  .t { padding: var(--space-2) var(--space-1); border-radius: var(--radius-m); background: var(--color-bg-sunken); border: 1px solid var(--color-border); }
  .t b { display: block; font-size: var(--text-m); font-variant-numeric: tabular-nums; }
  .t span { font-size: var(--text-xs); font-weight: 800; letter-spacing: .08em; }
  .t.a span { color: var(--color-deck-a-text); }
  .t.b span { color: var(--color-deck-b-text); }
  .sync { inline-size: 100%; }
  .master { display: grid; grid-template-columns: 1fr auto; align-items: center; justify-items: center; gap: var(--space-2); min-block-size: 140px; }
  level-meter { block-size: 100%; }
  .xf h3 { margin: 0 0 var(--space-2); font-size: var(--text-xs); font-weight: 700; letter-spacing: .1em; text-transform: uppercase; color: var(--color-text-subdued); text-align: center; }
  .transition {
    display: grid; gap: var(--space-2); padding: var(--space-3); border-radius: var(--radius-m);
    background: color-mix(in oklch, var(--color-accent) 14%, var(--color-bg-sunken));
    border: 1px solid color-mix(in oklch, var(--color-accent) 45%, transparent);
    font-size: var(--text-s); text-align: center;
  }
  .transition .btn { justify-self: center; }
  /* When the strip spans the full width (tablet), lay it out horizontally. */
  @container mixer (min-width: 560px) {
    .strip {
      grid-template-columns: minmax(150px, 1fr) auto minmax(220px, 1.6fr); align-items: center; column-gap: var(--space-5);
      grid-template-areas: "title title title" "tempo master xf" "sync master tr";
    }
    h2 { grid-area: title; }
    .tempo { grid-area: tempo; }
    .sync { grid-area: sync; }
    .master { grid-area: master; grid-row: span 2; min-inline-size: 180px; }
    .xf { grid-area: xf; }
    .transition { grid-area: tr; }
  }
`);

export class MixerStrip extends HTMLElement {
  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    root.adoptedStyleSheets = [baseSheet, mixSheet];
    root.innerHTML = `
      <div class="strip" part="strip">
        <h2>Mixer</h2>
        <div class="tempo" role="group" aria-label="Tempo">
          <div class="t a"><span>A</span><b class="bpm-a">—</b></div>
          <div class="t b"><span>B</span><b class="bpm-b">—</b></div>
        </div>
        <button class="btn sync" type="button" title="Set Deck B's tempo to match Deck A">${icon('sync')}<span>Sync B → A</span></button>
        <div class="master">
          <eq-knob class="master-knob" label="Master" name="Master volume" min="0" max="100" step="1" default="80" unit="percent" size="l"></eq-knob>
          <level-meter></level-meter>
        </div>
        <div class="transition" hidden role="group" aria-label="Timed transition">
          <span class="tr-text">Transition running</span>
          <button class="btn cancel" type="button">${icon('stop')}<span>Cancel transition</span></button>
        </div>
        <div class="xf">
          <h3 id="xf-label">Crossfader</h3>
          <x-fader name="Crossfader"></x-fader>
        </div>
      </div>`;
    /** @param {string} s */
    const $ = (s) => /** @type {any} */ (root.querySelector(s));
    this.$ = {
      a: $('.bpm-a'),
      b: $('.bpm-b'),
      sync: $('.sync'),
      master: $('.master-knob'),
      fader: /** @type {XFader} */ ($('x-fader')),
      tr: $('.transition'),
      trText: $('.tr-text'),
      cancel: $('.cancel'),
    };
    /** @type {AbortController | null} */
    this.ac = null;
    this.trTimer = 0;
  }

  connectedCallback() {
    this.ac = new AbortController();
    const signal = this.ac.signal;
    const store = /** @type {any} */ (app.store);
    const $ = this.$;

    $.sync.addEventListener('click', () => {
      store.dispatch({ type: 'SYNC_TEMPO' });
      announce(`Deck B synced to ${this.$.a.textContent} BPM`);
    }, { signal });

    $.cancel.addEventListener('click', () => {
      const t = store.state.mixer.transition;
      if (!t) return;
      const p = Math.min(1, (performance.now() - t.startedAt) / (t.durationSec * 1000));
      store.dispatch({ type: 'CANCEL_TRANSITION', value: t.from + (t.to - t.from) * p });
      announce('Transition cancelled');
    }, { signal });

    this.shadowRoot?.addEventListener('knob-change', (ev) => {
      const { value, phase } = /** @type {CustomEvent} */ (ev).detail;
      if (phase === 'start') return store.beginTransaction('Master volume');
      if (phase !== 'end') {
        store.dispatch({ type: 'SET_MASTER', value });
        announce(`Master volume, ${value} percent`, 'master');
      }
      if (phase === 'end') store.commitTransaction();
    }, { signal });

    this.shadowRoot?.addEventListener('fader-change', (ev) => {
      const { value, phase } = /** @type {CustomEvent} */ (ev).detail;
      if (phase === 'start') return store.beginTransaction('Crossfader');
      if (phase !== 'end') {
        store.dispatch({ type: 'SET_CROSSFADER', value });
        announce(`Crossfader, ${XFader.spoken(value)}`, 'xfader');
      }
      if (phase === 'end') store.commitTransaction();
    }, { signal });

    const offs = [
      store.subscribe('decks', () => this.renderTempo()),
      store.subscribe('mixer', () => this.renderMixer()),
    ];
    signal.addEventListener('abort', () => offs.forEach((f) => f()));
    this.renderTempo();
    this.renderMixer();
  }

  disconnectedCallback() {
    this.ac?.abort();
    clearInterval(this.trTimer);
  }

  renderTempo() {
    const s = /** @type {any} */ (app.store).state;
    const eff = (/** @type {any} */ d) => (d.bpm ? (Math.round(d.bpm * d.rate * 10) / 10).toFixed(1) : '—');
    this.$.a.textContent = eff(s.decks.A);
    this.$.b.textContent = eff(s.decks.B);
    this.$.sync.disabled = !(s.decks.A.bpm && s.decks.B.bpm);
  }

  renderMixer() {
    const m = /** @type {any} */ (app.store).state.mixer;
    this.$.master.value = m.master;
    const fader = this.$.fader;
    const t = m.transition;
    if (t) {
      fader._value = m.crossfader; // aria reflects the target
      fader.animateTransition(t);
    } else {
      fader.value = m.crossfader;
      fader.animateTransition(null);
    }
    clearInterval(this.trTimer);
    this.$.tr.hidden = !t;
    if (t) {
      const target = t.to === 0 ? 'Deck A' : t.to === 100 ? 'Deck B' : 'the middle';
      const tick = () => {
        const left = Math.max(0, t.durationSec - (performance.now() - t.startedAt) / 1000);
        this.$.trText.textContent = `Crossfading to ${target} · ${left.toFixed(1)} s left`;
      };
      tick();
      this.trTimer = window.setInterval(tick, 200);
    }
  }
}

customElements.define('mixer-strip', MixerStrip);
