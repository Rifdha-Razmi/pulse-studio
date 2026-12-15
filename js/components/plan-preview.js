// @ts-check
import { baseSheet, sheet, icon } from './shared-styles.js';
import { app } from '../app-context.js';
import { describeAction } from '../ai/schema.js';

/**
 * <plan-preview> — shows a mix plan in plain language before anything changes.
 * Property: plan ({ plan, source, ms } | null). Events: plan:apply, plan:cancel, prompt:submit (from clarifying chips).
 */

const previewSheet = sheet(`
  :host { display: block; }
  .card {
    display: grid; gap: var(--space-3); padding: var(--space-4); border-radius: var(--radius-l);
    background: var(--color-bg-sunken); border: 1px solid var(--color-border);
    min-block-size: 132px; align-content: start;
  }
  :host([data-state="ready"]) .card { border-color: color-mix(in oklch, var(--color-accent) 50%, var(--color-border)); }
  .idle { margin: 0; color: var(--color-text-subdued); font-size: var(--text-s); }
  .top { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); }
  h3 { margin: 0; font-size: var(--text-m); flex: 1 1 100%; }
  .pill {
    font-size: var(--text-xs); font-weight: 700; padding: 2px 8px; border-radius: var(--radius-pill);
    background: var(--color-bg-raised); border: 1px solid var(--color-border); color: var(--color-text-subdued);
  }
  .pill.ai { color: var(--color-accent-text); border-color: color-mix(in oklch, var(--color-accent) 50%, transparent); }
  ol { margin: 0; padding: 0; list-style: none; display: grid; gap: var(--space-2); }
  li {
    display: grid; grid-template-columns: auto 1fr; gap: var(--space-2); align-items: center;
    font-size: var(--text-s); font-variant-numeric: tabular-nums;
  }
  li::before {
    content: ''; inline-size: 8px; block-size: 8px; border-radius: 50%; background: var(--color-accent);
  }
  li.deck-a::before { background: var(--color-deck-a); }
  li.deck-b::before { background: var(--color-deck-b); }
  .notes { margin: 0; padding: var(--space-2) var(--space-3); border-radius: var(--radius-m); font-size: var(--text-s);
    background: color-mix(in oklch, var(--color-warning) 16%, transparent); border: 1px solid color-mix(in oklch, var(--color-warning) 50%, transparent); }
  .actions { display: flex; gap: var(--space-2); }
  .chips { display: flex; flex-wrap: wrap; gap: var(--space-2); }
  .chip {
    min-block-size: 30px; padding: 4px 14px; border-radius: var(--radius-pill); cursor: pointer; font: inherit; font-size: var(--text-s);
    border: 1px solid var(--color-accent); background: transparent; color: var(--color-text-base); font-weight: 600;
    &:hover { background: var(--color-bg-hover); }
  }
  .spinner { inline-size: 18px; block-size: 18px; border-radius: 50%; border: 2px solid var(--color-border-strong); border-top-color: var(--color-accent); animation: spin .8s linear infinite; }
  @keyframes spin { to { rotate: 1turn; } }
  @media (prefers-reduced-motion: reduce) { .spinner { animation-duration: 3s; } }
`);

export class PlanPreview extends HTMLElement {
  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    root.adoptedStyleSheets = [baseSheet, previewSheet];
    root.innerHTML = `<section class="card" aria-label="Plan preview"></section>`;
    this.$card = /** @type {HTMLElement} */ (root.querySelector('.card'));
    /** @type {{ plan: import('../ai/schema.js').Plan, source: 'ai'|'basic', ms: number } | null} */
    this._plan = null;
    this.state = 'idle';
  }

  connectedCallback() {
    this.render();
  }

  get plan() {
    return this._plan;
  }
  set plan(p) {
    this._plan = p;
    this.state = p ? 'ready' : 'idle';
    this.render();
  }

  setBusy() {
    this._plan = null;
    this.state = 'busy';
    this.render();
  }

  /** @param {string} summary */
  setApplied(summary) {
    this._plan = null;
    this.state = 'applied';
    this.appliedSummary = summary;
    this.render();
  }

  /** Focus the Apply button (used after a keyboard submit). */
  focusApply() {
    /** @type {HTMLElement | null | undefined} */ (this.shadowRoot?.querySelector('.apply'))?.focus();
  }

  /** @param {string} tag @param {string} [cls] @param {string} [text] */
  el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  render() {
    this.dataset.state = this.state;
    const card = this.$card;
    card.replaceChildren();
    if (this.state === 'idle') {
      card.append(this.el('p', 'idle', 'Your plan appears here. Nothing changes until you press Apply.'));
      return;
    }
    if (this.state === 'busy') {
      const row = this.el('div', 'top');
      row.append(this.el('span', 'spinner'), this.el('span', 'idle', 'Reading the vibe…'));
      card.append(row);
      return;
    }
    if (this.state === 'applied') {
      const row = this.el('div', 'top');
      const p = this.el('p', 'idle');
      p.innerHTML = `${icon('check')} `;
      p.append(`Applied: ${this.appliedSummary}. Press Ctrl+Z to undo.`);
      row.append(p);
      card.append(row);
      return;
    }
    const data = this._plan;
    if (!data) return;
    const { plan, source, ms } = data;
    const state = /** @type {any} */ (app.store).state;

    const top = this.el('div', 'top');
    top.append(this.el('h3', '', plan.summary));
    top.append(this.el('span', `pill ${source === 'ai' ? 'ai' : ''}`, source === 'ai' ? 'On-device AI' : 'Basic mode'));
    if (plan.actions.length) top.append(this.el('span', 'pill', `${Math.round(plan.confidence * 100)}% sure`));
    top.append(this.el('span', 'pill', `${ms} ms`));
    card.append(top);

    if (plan.actions.length) {
      const ol = this.el('ol');
      for (const a of plan.actions) {
        const deck = a.type === 'crossfade' ? '' : a.deck === 'A' ? 'deck-a' : 'deck-b';
        ol.append(this.el('li', deck, describeAction(a, state)));
      }
      card.append(ol);
    }
    if (plan.notes?.length) card.append(this.el('p', 'notes', plan.notes.join(' ')));

    if (plan.suggestions?.length && !plan.actions.length) {
      card.append(this.el('p', 'idle', 'Tell me a bit more — try one of these:'));
      const chips = this.el('div', 'chips');
      chips.setAttribute('role', 'group');
      chips.setAttribute('aria-label', 'Clarifying suggestions');
      for (const s of plan.suggestions) {
        const b = /** @type {HTMLButtonElement} */ (this.el('button', 'chip', s));
        b.type = 'button';
        b.addEventListener('click', () =>
          this.dispatchEvent(new CustomEvent('prompt:submit', { detail: { text: s, source: 'chip' }, bubbles: true, composed: true })),
        );
        chips.append(b);
      }
      card.append(chips);
    }

    const actions = this.el('div', 'actions');
    if (plan.actions.length) {
      const apply = /** @type {HTMLButtonElement} */ (this.el('button', 'btn btn-primary apply'));
      apply.type = 'button';
      apply.innerHTML = icon('check');
      apply.append(this.el('span', '', `Apply ${plan.actions.length} change${plan.actions.length === 1 ? '' : 's'}`));
      apply.addEventListener('click', () => this.dispatchEvent(new CustomEvent('plan:apply', { detail: { plan }, bubbles: true, composed: true })));
      actions.append(apply);
    }
    const cancel = /** @type {HTMLButtonElement} */ (this.el('button', 'btn cancel'));
    cancel.type = 'button';
    cancel.innerHTML = icon('x');
    cancel.append(this.el('span', '', plan.actions.length ? 'Cancel' : 'Dismiss'));
    cancel.addEventListener('click', () => this.dispatchEvent(new CustomEvent('plan:cancel', { bubbles: true, composed: true })));
    actions.append(cancel);
    card.append(actions);
  }
}

customElements.define('plan-preview', PlanPreview);
