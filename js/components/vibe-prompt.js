// @ts-check
import { baseSheet, sheet, icon } from './shared-styles.js';
import { app } from '../app-context.js';

/**
 * <vibe-prompt> — text + voice input with suggestion chips.
 * Emits `prompt:submit` { text, source: "text" | "voice" | "chip" } and `voice:toggle`.
 */

export const SUGGESTIONS = [
  'Make it warmer',
  'More bass on deck B',
  'Smoothly transition to a lo-fi rainy night EQ at 90 BPM',
  'Match the tempos',
  'Blend both tracks evenly',
  'Reset the EQ',
];

const promptSheet = sheet(`
  :host { display: block; }
  form { display: grid; gap: var(--space-3); }
  label { font-weight: 700; font-size: var(--text-m); }
  .sub { margin: -6px 0 0; font-size: var(--text-s); color: var(--color-text-subdued); }
  .field {
    display: grid; gap: var(--space-2); padding: var(--space-2);
    border-radius: var(--radius-l); background: var(--color-bg-sunken);
    border: 1px solid var(--color-border-strong);
    transition: border-color .15s, box-shadow .15s;
    &:focus-within { border-color: var(--color-focus); box-shadow: 0 0 0 2px var(--color-focus); }
  }
  textarea {
    resize: none; border: 0; background: transparent; color: var(--color-text-base);
    font: inherit; font-size: var(--text-m); line-height: 1.4; padding: var(--space-2);
    min-block-size: 3.2em; field-sizing: content; max-block-size: 8em; outline: none;
    &:focus-visible { outline: none; } /* the whole field shows the focus ring */
    &::placeholder { color: var(--color-text-subdued); }
  }
  .row { display: flex; align-items: center; gap: var(--space-2); }
  .grow { flex: 1; font-size: var(--text-xs); color: var(--color-text-subdued); padding-inline-start: var(--space-2); }
  .mic { inline-size: 40px; block-size: 40px; padding: 0; border-radius: 50%; }
  .mic[aria-pressed="true"] {
    background: var(--color-negative); color: var(--color-on-accent); border-color: transparent;
    animation: pulse 1.2s ease-in-out infinite;
  }
  @keyframes pulse { 50% { box-shadow: 0 0 0 8px color-mix(in oklch, var(--color-negative) 0%, transparent), 0 0 0 4px color-mix(in oklch, var(--color-negative) 35%, transparent); } }
  @media (prefers-reduced-motion: reduce) { .mic[aria-pressed="true"] { animation: none; } }
  .submit { block-size: 40px; padding-inline: var(--space-4); }
  .submit[aria-busy="true"] svg { animation: spin 1s linear infinite; }
  @keyframes spin { to { rotate: 1turn; } }
  .note { margin: 0; font-size: var(--text-xs); color: var(--color-text-subdued); }
  .chips { display: flex; flex-wrap: wrap; gap: var(--space-2); }
  .chip {
    min-block-size: 30px; padding: 4px 12px; border-radius: var(--radius-pill); cursor: pointer;
    border: 1px solid var(--color-border); background: var(--color-bg-raised); color: var(--color-text-base);
    font: inherit; font-size: var(--text-s); text-align: start;
    &:hover { border-color: var(--color-accent); background: var(--color-bg-hover); }
  }
  /* :has() — dim the submit button while the box is empty, without JS */
  /* Empty prompt: quieter button that still keeps full text contrast (no opacity fade). */
  form:has(textarea:placeholder-shown) .submit {
    background: var(--color-bg-raised); color: var(--color-text-base); border-color: var(--color-accent);
  }
`);

export class VibePrompt extends HTMLElement {
  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    root.adoptedStyleSheets = [baseSheet, promptSheet];
    root.innerHTML = `
      <form novalidate>
        <label for="q">Describe the vibe</label>
        <p class="sub" id="q-help">Type it or say it. You’ll see the plan before anything changes.</p>
        <div class="field">
          <textarea id="q" rows="2" maxlength="300" aria-describedby="q-help"
            placeholder="e.g. make it warmer and slow it to 90 BPM"></textarea>
          <div class="row">
            <span class="grow" aria-hidden="true">Enter to preview · Shift+Enter for a new line</span>
            <button class="btn mic" type="button" aria-pressed="false" aria-label="Voice prompt" title="Voice prompt (Ctrl+M)">${icon('mic')}</button>
            <button class="btn btn-primary submit" type="submit">${icon('sparkle')}<span>Preview plan</span></button>
          </div>
        </div>
        <p class="note voice-note" id="voice-note" hidden></p>
        <div class="chips" role="group" aria-label="Example prompts"></div>
      </form>`;
    /** @param {string} s */
    const $ = (s) => /** @type {any} */ (root.querySelector(s));
    this.$ = { form: $('form'), input: $('textarea'), mic: $('.mic'), submit: $('.submit'), note: $('.voice-note'), chips: $('.chips') };
    /** @type {AbortController | null} */
    this.ac = null;
    this.source = /** @type {'text'|'voice'|'chip'} */ ('text');
  }

  connectedCallback() {
    this.ac = new AbortController();
    const signal = this.ac.signal;
    const store = /** @type {any} */ (app.store);
    const $ = this.$;

    $.chips.replaceChildren(
      ...SUGGESTIONS.map((text) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'chip';
        b.textContent = text;
        b.addEventListener('click', () => {
          $.input.value = text;
          this.submit('chip');
        }, { signal });
        return b;
      }),
    );

    $.form.addEventListener('submit', (/** @type {Event} */ e) => {
      e.preventDefault();
      this.submit(this.source);
    }, { signal });
    $.input.addEventListener('keydown', (/** @type {KeyboardEvent} */ e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        this.submit(this.source);
      }
    }, { signal });
    $.input.addEventListener('input', () => (this.source = 'text'), { signal });
    $.mic.addEventListener('click', () => this.dispatchEvent(new CustomEvent('voice:toggle', { bubbles: true, composed: true })), { signal });

    const off = store.subscribe('ui.voice', (/** @type {any} */ v) => this.renderVoice(v));
    signal.addEventListener('abort', off);
    this.renderVoice(store.state.ui.voice);
  }

  disconnectedCallback() {
    this.ac?.abort();
  }

  /** @param {'text'|'voice'|'chip'} source */
  submit(source) {
    const text = this.$.input.value.trim();
    if (!text) {
      this.$.input.focus();
      return;
    }
    this.dispatchEvent(new CustomEvent('prompt:submit', { detail: { text, source }, bubbles: true, composed: true }));
  }

  /** @param {boolean} v */
  set busy(v) {
    this.$.submit.setAttribute('aria-busy', String(v));
    this.$.submit.disabled = v;
  }

  /** @param {string} text */
  setText(text) {
    this.$.input.value = text;
  }

  focusInput() {
    this.$.input.focus();
    this.$.input.select();
  }

  /** @param {any} v */
  renderVoice(v) {
    const $ = this.$;
    const listening = v.status === 'listening';
    $.mic.setAttribute('aria-pressed', String(listening));
    $.mic.setAttribute('aria-label', listening ? 'Stop listening' : v.status === 'needs-install' ? 'Voice prompt — install speech pack' : 'Voice prompt');
    const usable = ['ready', 'listening', 'needs-install', 'installing'].includes(v.status);
    $.mic.disabled = !usable || v.status === 'installing';
    $.note.hidden = !v.reason;
    $.note.textContent = v.reason || '';
    if (v.reason) $.mic.setAttribute('aria-describedby', 'voice-note');
    else $.mic.removeAttribute('aria-describedby');
    if (listening || (v.transcript && v.status === 'ready' && this.source === 'voice')) {
      $.input.value = v.transcript;
      this.source = 'voice';
    }
    if (listening) this.source = 'voice';
  }
}

customElements.define('vibe-prompt', VibePrompt);
