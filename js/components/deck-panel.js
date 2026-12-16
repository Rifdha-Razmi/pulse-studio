// @ts-check
import { baseSheet, sheet, icon } from './shared-styles.js';
import { app, telemetry } from '../app-context.js';
import { announce, dbText, clockTime } from '../util/announce.js';
import './eq-knob.js';
import './waveform-view.js';

/**
 * <deck-panel deck="A"> — track info, transport, scrolling waveform, 3-band EQ and gain.
 * Never talks to the audio engine: emits deck:load / deck:play / deck:cue / deck:eject / deck:seek
 * events and dispatches store actions for mix parameters.
 */

export const ACCEPT = '.wav,.mp3,.flac,.ogg,.oga,.m4a,.mp4,.aac,audio/wav,audio/x-wav,audio/mpeg,audio/flac,audio/ogg,audio/mp4,audio/x-m4a,audio/aac';

const deckSheet = sheet(`
  :host {
    --tone: var(--color-deck-a);
    display: block; container-type: inline-size; container-name: deck;
  }
  :host([deck="B"]) { --tone: var(--color-deck-b); }
  .deck {
    position: relative; display: grid; gap: var(--space-4);
    grid-template-areas: "head" "wave" "transport" "eq";
    padding: var(--space-5); border-radius: var(--radius-l);
    background:
      radial-gradient(120% 80% at 0% 0%, color-mix(in oklch, var(--tone) 10%, transparent), transparent 60%),
      var(--color-bg-elevated);
    border: 1px solid var(--color-border);
    box-shadow: var(--shadow-panel);
    transition: border-color .25s, box-shadow .25s;
  }
  :host([data-playing]) .deck {
    border-color: color-mix(in oklch, var(--tone) 55%, var(--color-border));
    box-shadow: var(--shadow-panel), 0 0 0 1px color-mix(in oklch, var(--tone) 30%, transparent), 0 10px 40px -12px color-mix(in oklch, var(--tone) 45%, transparent);
  }
  :host([data-drag]) .deck { border-color: var(--tone); border-style: dashed; }

  .head { grid-area: head; display: grid; grid-template-columns: auto 1fr auto; gap: var(--space-3); align-items: center; min-inline-size: 0; }
  .badge {
    display: grid; place-items: center; inline-size: 40px; block-size: 40px; border-radius: 12px;
    background: var(--tone); color: var(--color-on-deck); font-weight: 900; font-size: 1.25rem;
    box-shadow: 0 6px 18px -6px color-mix(in oklch, var(--tone) 70%, transparent);
  }
  .meta { min-inline-size: 0; }
  .name {
    margin: 0; font-size: var(--text-m); font-weight: 700; letter-spacing: -.01em;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .sub { margin: 2px 0 0; font-size: var(--text-s); color: var(--color-text-subdued); font-variant-numeric: tabular-nums; }
  .bpm { text-align: end; line-height: 1; }
  .bpm-val { display: block; font-size: 1.75rem; font-weight: 800; font-variant-numeric: tabular-nums; letter-spacing: -.02em; }
  .bpm-unit { font-size: var(--text-xs); font-weight: 700; letter-spacing: .1em; color: var(--color-text-subdued); }
  .bpm-orig { display: block; margin-block-start: 4px; font-size: var(--text-xs); color: var(--color-text-subdued); min-block-size: 1em; }

  .stage {
    grid-area: wave; position: relative; block-size: 128px; border-radius: var(--radius-m);
    background: var(--color-bg-sunken); border: 1px solid var(--color-border); overflow: hidden;
  }
  waveform-view { position: absolute; inset: var(--space-2); }
  .overlay {
    position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; gap: var(--space-2);
    padding: var(--space-3); text-align: center; background: var(--color-bg-sunken);
  }
  .overlay p { margin: 0; font-size: var(--text-s); color: var(--color-text-subdued); }
  .overlay .hint { font-size: var(--text-xs); }
  .drop-title { color: var(--color-text-base); font-weight: 650; }
  .error-text { color: var(--color-negative-text); font-weight: 600; max-inline-size: 40ch; }
  progress {
    inline-size: min(260px, 80%); block-size: 6px; appearance: none; border: 0; border-radius: var(--radius-pill);
    background: var(--color-knob-track); overflow: hidden;
  }
  progress::-webkit-progress-bar { background: var(--color-knob-track); }
  progress::-webkit-progress-value { background: var(--tone); border-radius: var(--radius-pill); transition: inline-size .2s; }
  progress::-moz-progress-bar { background: var(--tone); }
  :host([data-drag]) .stage::after {
    content: 'Drop to load on Deck A'; position: absolute; inset: 0; display: grid; place-items: center;
    background: color-mix(in oklch, var(--tone) 22%, var(--color-bg-sunken)); font-weight: 700;
  }

  :host([deck="B"][data-drag]) .stage::after { content: 'Drop to load on Deck B'; }

  .transport { grid-area: transport; display: flex; align-items: center; gap: var(--space-2); flex-wrap: wrap; }
  .play {
    inline-size: 52px; block-size: 52px; padding: 0; border-radius: 50%;
    background: var(--tone); color: var(--color-on-deck); border: 0;
    box-shadow: 0 8px 20px -8px color-mix(in oklch, var(--tone) 80%, transparent);
    svg.icon { inline-size: 22px; block-size: 22px; }
    &:hover { background: color-mix(in oklch, var(--tone) 88%, white); }
  }
  .cue { min-inline-size: 52px; block-size: 40px; font-weight: 800; letter-spacing: .06em; }
  .spacer { flex: 1; }
  .kbd { font-size: var(--text-xs); color: var(--color-text-subdued); }

  .eq {
    grid-area: eq; display: grid; grid-template-columns: repeat(3, 1fr) auto 1fr; align-items: end; justify-items: center;
    gap: var(--space-2); padding: var(--space-3) var(--space-2) var(--space-2);
    border-radius: var(--radius-m); background: var(--color-bg-sunken); border: 1px solid var(--color-border);
  }
  .divider { inline-size: 1px; align-self: stretch; background: var(--color-border); }
  fieldset { display: contents; }
  legend { position: absolute; inline-size: 1px; block-size: 1px; overflow: hidden; clip: rect(0 0 0 0); }

  /* Container query: respond to the panel's width, not the viewport. */
  @container deck (max-width: 420px) {
    .deck { padding: var(--space-4); gap: var(--space-3); }
    .stage { block-size: 96px; }
    .eq { grid-template-columns: repeat(2, 1fr); row-gap: var(--space-3); padding: var(--space-3) var(--space-2); }
    .divider { display: none; }
    eq-knob { --size: 46px; }
    .bpm-val { font-size: 1.35rem; }
    .kbd, .load span, .eject span { display: none; }
    .play { inline-size: 46px; block-size: 46px; }
  }
`);

/** @type {Record<string, string>} */
const BAND_NAMES = { low: 'low', mid: 'mid', high: 'high' };

export class DeckPanel extends HTMLElement {
  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    root.adoptedStyleSheets = [baseSheet, deckSheet];
    /** @type {AbortController | null} */
    this.ac = null;
    this.timeTimer = 0;
  }

  get deck() {
    return /** @type {'A'|'B'} */ (this.getAttribute('deck') ?? 'A');
  }

  build() {
    this.shownPlaying = undefined; // fresh DOM: the play icon must be drawn again
    const d = this.deck;
    const tone = d.toLowerCase();
    const root = /** @type {ShadowRoot} */ (this.shadowRoot);
    root.innerHTML = `
      <article class="deck" part="deck">
        <div class="head">
          <span class="badge" aria-hidden="true">${d}</span>
          <div class="meta">
            <p class="name">No track loaded</p>
            <p class="sub"><span class="time">0:00 / 0:00</span></p>
          </div>
          <div class="bpm">
            <span class="bpm-val">—</span><span class="bpm-unit">BPM</span>
            <span class="bpm-orig"></span>
          </div>
        </div>
        <div class="stage">
          <waveform-view deck="${d}"></waveform-view>
          <div class="overlay empty-ov">
            <p class="drop-title">Drop an audio file here</p>
            <button class="btn btn-primary pick" type="button">${icon('upload')}<span>Choose file</span></button>
            <p class="hint">WAV, MP3, FLAC, OGG or M4A · up to 200 MB or 20 min</p>
          </div>
          <div class="overlay loading-ov" hidden>
            <p class="drop-title load-name">Loading…</p>
            <progress max="1" value="0" aria-label="Loading Deck ${d}"></progress>
            <p class="hint">Decoding off the main thread</p>
          </div>
          <div class="overlay error-ov" hidden>
            <p class="error-text"></p>
            <button class="btn pick" type="button">${icon('upload')}<span>Choose another file</span></button>
          </div>
        </div>
        <div class="transport">
          <button class="btn play" type="button" aria-label="Play Deck ${d}" title="Play / pause (Space when this deck is focused)">${icon('play')}</button>
          <button class="btn cue" type="button" aria-label="Cue Deck ${d}" title="Cue (${d === 'A' ? 'Q' : 'W'})">CUE</button>
          <span class="kbd" aria-hidden="true">${d === 'A' ? 'Q' : 'W'} = cue</span>
          <span class="spacer"></span>
          <button class="btn btn-ghost load" type="button" aria-label="Load a file into Deck ${d}">${icon('upload')}<span>Load</span></button>
          <button class="btn btn-ghost eject" type="button" aria-label="Eject Deck ${d}">${icon('eject')}<span>Eject</span></button>
          <input class="file" type="file" accept="${ACCEPT}" hidden aria-hidden="true" tabindex="-1">
        </div>
        <div class="eq" role="group" aria-label="Deck ${d} EQ and gain">
          <eq-knob tone="${tone}" band="low" label="Low" name="Deck ${d} low EQ" min="-12" max="12" step="1" unit="db"></eq-knob>
          <eq-knob tone="${tone}" band="mid" label="Mid" name="Deck ${d} mid EQ" min="-12" max="12" step="1" unit="db"></eq-knob>
          <eq-knob tone="${tone}" band="high" label="High" name="Deck ${d} high EQ" min="-12" max="12" step="1" unit="db"></eq-knob>
          <span class="divider" aria-hidden="true"></span>
          <eq-knob tone="${tone}" band="gain" label="Gain" name="Deck ${d} gain" min="-24" max="6" step="1" unit="db"></eq-knob>
        </div>
      </article>`;
    /** @param {string} s */
    const $ = (s) => /** @type {HTMLElement} */ (root.querySelector(s));
    this.$ = {
      name: $('.name'),
      time: $('.time'),
      bpm: $('.bpm-val'),
      orig: $('.bpm-orig'),
      empty: $('.empty-ov'),
      loading: $('.loading-ov'),
      loadName: $('.load-name'),
      progress: /** @type {HTMLProgressElement} */ ($('progress')),
      error: $('.error-ov'),
      errorText: $('.error-text'),
      play: /** @type {HTMLButtonElement} */ ($('.play')),
      cue: /** @type {HTMLButtonElement} */ ($('.cue')),
      eject: /** @type {HTMLButtonElement} */ ($('.eject')),
      file: /** @type {HTMLInputElement} */ ($('.file')),
      knobs: /** @type {NodeListOf<any>} */ (root.querySelectorAll('eq-knob')),
    };
  }

  connectedCallback() {
    this.build();
    this.ac = new AbortController();
    const signal = this.ac.signal;
    const store = /** @type {any} */ (app.store);
    const d = this.deck;
    const $ = /** @type {any} */ (this.$);
    const emit = (/** @type {string} */ type, detail = {}) =>
      this.dispatchEvent(new CustomEvent(type, { detail: { deck: d, ...detail }, bubbles: true, composed: true }));

    $.play.addEventListener('click', () => emit('deck:play'), { signal });
    $.cue.addEventListener('click', () => emit('deck:cue'), { signal });
    $.eject.addEventListener('click', () => emit('deck:eject'), { signal });
    for (const b of this.shadowRoot?.querySelectorAll('.pick, .load') ?? []) {
      b.addEventListener('click', () => $.file.click(), { signal });
    }
    $.file.addEventListener('change', () => {
      const f = $.file.files?.[0];
      if (f) emit('deck:load', { file: f });
      $.file.value = '';
    }, { signal });

    let depth = 0;
    this.addEventListener('dragenter', (e) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
      depth++;
      this.toggleAttribute('data-drag', true);
    }, { signal });
    this.addEventListener('dragover', (e) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }, { signal });
    this.addEventListener('dragleave', () => {
      depth = Math.max(0, depth - 1);
      if (!depth) this.removeAttribute('data-drag');
    }, { signal });
    this.addEventListener('drop', (e) => {
      e.preventDefault();
      depth = 0;
      this.removeAttribute('data-drag');
      const f = e.dataTransfer?.files?.[0];
      if (f) emit('deck:load', { file: f });
    }, { signal });

    this.shadowRoot?.addEventListener('knob-change', (ev) => {
      const e = /** @type {CustomEvent} */ (ev);
      const knob = /** @type {any} */ (e.target);
      const band = knob.getAttribute('band');
      const { value, phase } = e.detail;
      const isGain = band === 'gain';
      const label = isGain ? `Deck ${d} gain` : `Deck ${d} ${BAND_NAMES[band]} EQ`;
      if (phase === 'start') return store.beginTransaction(label);
      if (phase !== 'end') {
        store.dispatch(isGain ? { type: 'SET_GAIN', deck: d, gainDb: value } : { type: 'SET_EQ', deck: d, band, gainDb: value });
        announce(`Deck ${d} ${isGain ? 'gain' : BAND_NAMES[band]}, ${dbText(value)}`, `knob-${d}-${band}`);
      }
      if (phase === 'end') store.commitTransaction();
    }, { signal });

    const offs = [
      store.subscribe(`decks.${d}`, () => this.render()),
    ];
    signal.addEventListener('abort', () => offs.forEach((f) => f()));
    const onTransport = (/** @type {'A'|'B'} */ id) => id === d && this.updateTime();
    telemetry.transportListeners.add(onTransport);
    signal.addEventListener('abort', () => telemetry.transportListeners.delete(onTransport));
    this.render();
  }

  disconnectedCallback() {
    this.ac?.abort();
    this.ac = null;
    clearInterval(this.timeTimer);
    this.timeTimer = 0;
  }

  render() {
    const store = /** @type {any} */ (app.store);
    const s = store.state.decks[this.deck];
    const $ = /** @type {any} */ (this.$);
    const d = this.deck;

    $.name.textContent = s.track?.name ?? (s.status === 'error' ? 'Load failed' : 'No track loaded');
    $.name.title = s.track?.name ?? '';
    $.empty.hidden = s.status !== 'empty';
    $.loading.hidden = s.status !== 'loading';
    $.error.hidden = s.status !== 'error';
    $.errorText.textContent = s.error;
    if (s.status === 'loading') {
      $.loadName.textContent = `Loading ${s.track?.name ?? ''}…`;
      $.progress.value = s.progress;
    }

    const ready = s.status === 'ready';
    $.play.disabled = !ready;
    $.cue.disabled = !ready;
    $.eject.disabled = s.status === 'empty' || s.status === 'loading';
    if (this.shownPlaying !== s.playing) {
      // Only touch the DOM when the state really changed (keeps knob turns cheap).
      this.shownPlaying = s.playing;
      $.play.innerHTML = icon(s.playing ? 'pause' : 'play');
    }
    $.play.setAttribute('aria-label', `${s.playing ? 'Pause' : 'Play'} Deck ${d}`);
    this.toggleAttribute('data-playing', s.playing);

    const eff = s.bpm ? Math.round(s.bpm * s.rate * 10) / 10 : null;
    $.bpm.textContent = eff ? eff.toFixed(1) : '—';
    $.orig.textContent = eff && Math.abs(s.rate - 1) > 0.0005 ? `orig ${s.bpm.toFixed(1)} · ${s.rate > 1 ? '+' : ''}${((s.rate - 1) * 100).toFixed(1)}%` : ready && !s.bpm ? 'not detected' : '';

    for (const k of $.knobs) {
      const band = k.getAttribute('band');
      k.value = band === 'gain' ? s.gainDb : s.eq[band];
    }

    if (s.playing && !this.timeTimer) this.timeTimer = window.setInterval(() => this.updateTime(), 250);
    else if (!s.playing && this.timeTimer) {
      clearInterval(this.timeTimer);
      this.timeTimer = 0;
    }
    this.updateTime();
  }

  updateTime() {
    const store = /** @type {any} */ (app.store);
    const s = store.state.decks[this.deck];
    const dur = s.track?.duration ?? 0;
    /** @type {any} */ (this.$).time.textContent = `${clockTime(telemetry.getPosition(this.deck))} / ${clockTime(dur)}`;
  }
}

customElements.define('deck-panel', DeckPanel);
