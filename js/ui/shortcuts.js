// @ts-check
/**
 * Global keyboard map.
 * Space play/pause focused deck · Q/W cue A/B · Ctrl/Cmd+Z undo · Ctrl/Cmd+Shift+Z redo
 * Ctrl/Cmd+K focus prompt · Ctrl/Cmd+M voice · ? shortcuts · Ctrl+Shift+D diagnostics.
 * Arrow keys / Home / End / Enter are handled by the focused slider itself.
 */
import { deepActive } from './confirm.js';

/**
 * @param {{
 *   undo: () => void, redo: () => void, focusPrompt: () => void, voice: () => void,
 *   help: () => void, diagnostics: () => void, toggleDeck: (d: 'A'|'B') => void, cue: (d: 'A'|'B') => void,
 * }} actions
 */
export function installShortcuts(actions) {
  /** @type {'A'|'B'} */
  let lastDeck = 'A';

  document.addEventListener('focusin', () => {
    const d = focusedDeck();
    if (d) lastDeck = d;
  });

  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented) return;
    const mod = e.ctrlKey || e.metaKey;
    const el = deepActive();
    const typing = !!el && (el.matches('input, textarea, select, [contenteditable="true"]'));
    const key = e.key.toLowerCase();

    if (mod && key === 'k') {
      e.preventDefault();
      actions.focusPrompt();
      return;
    }
    if (mod && key === 'm') {
      e.preventDefault();
      actions.voice();
      return;
    }
    if (mod && e.shiftKey && key === 'd') {
      e.preventDefault();
      actions.diagnostics();
      return;
    }
    if (mod && !typing && (key === 'z' || key === 'y')) {
      e.preventDefault();
      if (key === 'y' || e.shiftKey) actions.redo();
      else actions.undo();
      return;
    }
    if (mod || e.altKey || typing) return;
    if (document.querySelector('dialog[open]') || anyShadowDialogOpen()) return;

    if (e.key === '?') {
      e.preventDefault();
      actions.help();
      return;
    }
    if (e.key === ' ') {
      // Let buttons, links and summaries handle Space natively.
      if (el && el.matches('button, a, summary, [role="button"]')) return;
      e.preventDefault();
      actions.toggleDeck(focusedDeck() ?? lastDeck);
      return;
    }
    if (key === 'q') {
      e.preventDefault();
      actions.cue('A');
    } else if (key === 'w') {
      e.preventDefault();
      actions.cue('B');
    }
  });
}

/** @returns {'A'|'B'|null} */
function focusedDeck() {
  const host = document.activeElement;
  const panel = host?.closest?.('deck-panel');
  const d = panel?.getAttribute('deck');
  return d === 'A' || d === 'B' ? d : null;
}

function anyShadowDialogOpen() {
  const pd = /** @type {any} */ (document.querySelector('preset-dialog'));
  return !!pd?.isOpen;
}
