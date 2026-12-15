// @ts-check
import { baseSheet, sheet, icon } from './shared-styles.js';
import { deepActive } from '../ui/confirm.js';

/**
 * <preset-dialog> — wraps a native <dialog> for saving, loading and deleting presets.
 * Property: presets (array). Events: preset:save { name }, preset:load { id }, preset:delete { id, name }.
 * open() remembers the opener and returns focus to it on close.
 */

const dialogSheet = sheet(`
  dialog {
    inline-size: min(520px, calc(100vw - 32px)); max-block-size: min(680px, calc(100vh - 48px));
    padding: 0; border: 1px solid var(--color-border-strong); border-radius: var(--radius-l);
    background: var(--color-bg-elevated); color: var(--color-text-base); box-shadow: var(--shadow-dialog);
  }
  dialog::backdrop { background: var(--color-backdrop); }
  .inner { display: grid; gap: var(--space-4); padding: var(--space-5); }
  header { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); }
  h2 { margin: 0; font-size: var(--text-l); }
  .close { inline-size: 36px; block-size: 36px; padding: 0; }
  form.save { display: grid; grid-template-columns: 1fr auto; gap: var(--space-2); align-items: end; }
  label { display: grid; gap: var(--space-1); font-size: var(--text-s); font-weight: 600; }
  input {
    block-size: 40px; padding: 0 var(--space-3); border-radius: var(--radius-m); font: inherit;
    border: 1px solid var(--color-border-strong); background: var(--color-bg-sunken); color: var(--color-text-base);
    &:focus-visible { outline: 3px solid var(--color-focus); outline-offset: 1px; }
  }
  .save-btn { block-size: 40px; }
  /* :has() — the Save button looks disabled while the name is invalid (empty). */
  form.save:has(:invalid) .save-btn { opacity: .5; }
  .help { margin: 0; font-size: var(--text-xs); color: var(--color-text-subdued); grid-column: 1 / -1; }
  h3 { margin: 0; font-size: var(--text-s); text-transform: uppercase; letter-spacing: .1em; color: var(--color-text-subdued); }
  ul { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--space-2); overflow: auto; max-block-size: 340px; }
  li {
    display: grid; grid-template-columns: 1fr auto auto; gap: var(--space-2); align-items: center;
    padding: var(--space-2) var(--space-3); border-radius: var(--radius-m);
    background: var(--color-bg-sunken); border: 1px solid var(--color-border);
  }
  .pname { font-weight: 650; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .pdate { display: block; font-size: var(--text-xs); color: var(--color-text-subdued); font-weight: 400; }
  .empty { margin: 0; color: var(--color-text-subdued); font-size: var(--text-s); }
  .danger:hover { color: var(--color-negative-text); border-color: var(--color-negative); }
`);

const fmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export class PresetDialog extends HTMLElement {
  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    root.adoptedStyleSheets = [baseSheet, dialogSheet];
    root.innerHTML = `
      <dialog aria-labelledby="pd-title">
        <div class="inner">
          <header>
            <h2 id="pd-title">Presets</h2>
            <button class="btn btn-ghost close" type="button" aria-label="Close presets">${icon('x')}</button>
          </header>
          <form class="save">
            <label>Save the current mix as
              <input name="name" required maxlength="40" autocomplete="off" placeholder="e.g. Rainy Night">
            </label>
            <button class="btn btn-primary save-btn" type="submit">Save preset</button>
            <p class="help">Saves EQ, gain, crossfader and master volume — not the tracks.</p>
          </form>
          <section aria-labelledby="pd-list">
            <h3 id="pd-list">Saved presets</h3>
            <ul></ul>
            <p class="empty">No presets yet.</p>
          </section>
        </div>
      </dialog>`;
    /** @param {string} s */
    const $ = (s) => /** @type {any} */ (root.querySelector(s));
    this.$ = { dialog: $('dialog'), form: $('form'), input: $('input'), list: $('ul'), empty: $('.empty'), close: $('.close') };
    /** @type {any[]} */
    this._presets = [];
    /** @type {HTMLElement | null} */
    this.opener = null;
    /** @type {AbortController | null} */
    this.ac = null;
  }

  connectedCallback() {
    this.ac = new AbortController();
    const signal = this.ac.signal;
    const $ = this.$;
    $.close.addEventListener('click', () => $.dialog.close(), { signal });
    $.form.addEventListener('submit', (/** @type {Event} */ e) => {
      e.preventDefault();
      if (!$.form.reportValidity()) return;
      const name = $.input.value.trim();
      if (!name) return;
      this.dispatchEvent(new CustomEvent('preset:save', { detail: { name }, bubbles: true, composed: true }));
      $.form.reset();
    }, { signal });
    $.dialog.addEventListener('close', () => {
      if (this.opener?.isConnected) this.opener.focus();
      this.opener = null;
    }, { signal });
    this.render();
  }

  disconnectedCallback() {
    this.ac?.abort();
  }

  get isOpen() {
    return this.$.dialog.open;
  }

  open() {
    this.opener = deepActive();
    this.$.dialog.showModal();
    this.$.input.focus();
  }

  close() {
    this.$.dialog.close();
  }

  /** @param {any[]} list */
  set presets(list) {
    this._presets = list;
    this.render();
  }

  render() {
    const { list, empty } = this.$;
    list.replaceChildren();
    empty.hidden = this._presets.length > 0;
    for (const p of this._presets) {
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.className = 'pname';
      name.textContent = p.name;
      const date = document.createElement('span');
      date.className = 'pdate';
      date.textContent = `Updated ${fmt.format(new Date(p.updatedAt))}`;
      name.append(date);
      const load = document.createElement('button');
      load.type = 'button';
      load.className = 'btn';
      load.textContent = 'Load';
      load.setAttribute('aria-label', `Load preset ${p.name}`);
      load.addEventListener('click', () => this.dispatchEvent(new CustomEvent('preset:load', { detail: { id: p.id }, bubbles: true, composed: true })));
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'btn btn-ghost danger';
      del.textContent = 'Delete';
      del.setAttribute('aria-label', `Delete preset ${p.name}`);
      del.addEventListener('click', () => this.dispatchEvent(new CustomEvent('preset:delete', { detail: { id: p.id, name: p.name }, bubbles: true, composed: true })));
      li.append(name, load, del);
      list.append(li);
    }
  }

  /** Move focus somewhere sensible after an item is removed. */
  focusList() {
    const first = /** @type {HTMLElement | null} */ (this.$.list.querySelector('button'));
    (first ?? this.$.input).focus();
  }
}

customElements.define('preset-dialog', PresetDialog);
