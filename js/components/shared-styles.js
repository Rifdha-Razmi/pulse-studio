// @ts-check
/**
 * Constructable stylesheets shared by every component's shadow root (parsed once).
 * Components read semantic tokens only; the tokens inherit from :root through the shadow boundary.
 */

/** @param {TemplateStringsArray | string} src */
export function sheet(src) {
  const s = new CSSStyleSheet();
  s.replaceSync(typeof src === 'string' ? src : src.join(''));
  return s;
}

export const baseSheet = sheet(`
  :host { box-sizing: border-box; font: inherit; color: var(--color-text-base); }
  *, *::before, *::after { box-sizing: inherit; }
  [hidden][hidden] { display: none; }
  button { font: inherit; color: inherit; }
  .visually-hidden {
    position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
    overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0;
  }
  :focus-visible { outline: 3px solid var(--color-focus); outline-offset: 2px; }
  .btn {
    display: inline-flex; align-items: center; justify-content: center; gap: var(--space-2);
    min-block-size: 32px; min-inline-size: 32px; padding: 0 var(--space-3);
    border: 1px solid var(--color-border); border-radius: var(--radius-pill);
    background: var(--color-bg-raised); color: var(--color-text-base);
    font-size: var(--text-s); font-weight: 600; cursor: pointer;
    transition: background-color .15s, border-color .15s, transform .1s;
    &:hover { background: var(--color-bg-hover); border-color: var(--color-border-strong); }
    &:active { transform: scale(.97); }
    &:disabled { opacity: .5; cursor: not-allowed; transform: none; }
  }
  .btn-primary {
    background: var(--color-accent); border-color: transparent; color: var(--color-on-accent);
    &:hover { background: var(--color-accent-hover); border-color: transparent; }
  }
  .btn-ghost { background: transparent; border-color: transparent; }
  svg.icon { inline-size: 18px; block-size: 18px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; flex: none; }
`);

/** Small inline icon set (stroke icons drawn for this project). */
export const ICONS = {
  play: '<path d="M7 4.5v15l12-7.5z" fill="currentColor" stroke="none"/>',
  pause: '<rect x="6" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none"/><rect x="14" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none"/>',
  cue: '<path d="M5 5v14"/><path d="M9 12l10-7v14z" fill="currentColor" stroke="none"/>',
  eject: '<path d="M5 15h14L12 6z" fill="currentColor" stroke="none"/><path d="M5 19h14"/>',
  upload: '<path d="M12 16V4"/><path d="M7 9l5-5 5 5"/><path d="M4 20h16"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/>',
  sparkle: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  check: '<path d="M5 12l5 5L20 7"/>',
  sync: '<path d="M4 12a8 8 0 0 1 13.7-5.7L20 8"/><path d="M20 3v5h-5"/><path d="M20 12a8 8 0 0 1-13.7 5.7L4 16"/><path d="M4 21v-5h5"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none"/>',
};

/** @param {keyof typeof ICONS} name */
export const icon = (name) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICONS[name]}</svg>`;
