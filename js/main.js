// @ts-check
/** Bootstraps the store, audio engine, services and components, then wires them together. */
import { installGlobalHandlers, observeVitals, log } from './util/diagnostics.js';
import { createStore } from './store/store.js';
import { handlers, createInitialState, DECKS } from './store/actions.js';
import { app } from './app-context.js';
import { AudioEngine } from './audio/engine.js';
import { TrackLoader } from './audio/track-loader.js';
import { SessionService } from './storage/session-service.js';
import { PromptService } from './ai/prompt-service.js';
import { VoiceService } from './ai/voice.js';
import { initAnnouncer, announce, announceError } from './util/announce.js';
import { humanMessage, StorageQuotaError } from './util/errors.js';
import * as opfs from './storage/opfs.js';
import { deleteDatabase } from './storage/idb.js';
import { confirmAction } from './ui/confirm.js';
import { installShortcuts } from './ui/shortcuts.js';
import { createSessionsUI } from './ui/sessions-ui.js';
import {
  byId, openDialog, wireDialogCloseButtons, applyTheme, renderAiBadge, renderSave,
  startLevelText, refreshStorage, renderDiagnostics, wireDiagnostics,
} from './ui/shell.js';

installGlobalHandlers();
observeVitals();
performance.mark('boot:start');

const store = createStore(createInitialState(), { handlers, historyLimit: 100 });
app.store = store;
const engine = new AudioEngine(store);
engine.build();
engine.subscribe();
const workletReady = engine.loadWorklet();

initAnnouncer(byId('live-polite'), byId('live-assertive'));

// Components are defined only after the store exists (they read it in connectedCallback).
await Promise.all([
  import('./components/deck-panel.js'),
  import('./components/mixer-strip.js'),
  import('./components/spectrum-view.js'),
  import('./components/vibe-prompt.js'),
  import('./components/plan-preview.js'),
  import('./components/preset-dialog.js'),
]);

const sessions = new SessionService(store);
const prompts = new PromptService(store);
const voice = new VoiceService(store);
const loader = new TrackLoader(store, engine);

const vibe = /** @type {any} */ (document.querySelector('vibe-prompt'));
const preview = /** @type {any} */ (document.querySelector('plan-preview'));
const presetDlg = /** @type {any} */ (document.querySelector('preset-dialog'));

store.subscribe('ui.ai', (ai) => {
  renderAiBadge(ai);
  renderAiSettings(ai);
});
store.subscribe('ui.voice', (v) => renderVoiceSettings(v));
store.subscribe('ui.save', (s) => renderSave(s));
store.onHistory(() => {
  byId('undo-btn').disabled = !store.canUndo();
  byId('redo-btn').disabled = !store.canRedo();
  byId('history-text').textContent = `History: ${store.history.size} step${store.history.size === 1 ? '' : 's'}`;
});
startLevelText();
wireDialogCloseButtons();
wireDiagnostics();

byId('ai-dismiss').addEventListener('click', () => {
  store.dispatch({ type: 'SET_AI', ai: { badgeDismissed: true } });
  sessions.saveSettings({ dismissedTips: { ...sessions.settings.dismissedTips, aiBadge: true } });
  announce('Notice dismissed');
});

byId('theme-select').addEventListener('change', (/** @type {Event} */ e) => {
  const theme = /** @type {HTMLSelectElement} */ (e.target).value;
  store.dispatch({ type: 'SET_THEME', theme });
  applyTheme(theme, true);
  sessions.saveSettings({ theme });
});

function undo() {
  const e = store.undo();
  announce(e ? `Undid: ${e.label}` : 'Nothing to undo');
}
function redo() {
  const e = store.redo();
  announce(e ? `Redid: ${e.label}` : 'Nothing to redo');
}
byId('undo-btn').addEventListener('click', undo);
byId('redo-btn').addEventListener('click', redo);

document.addEventListener('deck:play', (e) => toggleDeck(/** @type {CustomEvent} */ (e).detail.deck));
document.addEventListener('deck:cue', (e) => cueDeck(/** @type {CustomEvent} */ (e).detail.deck));
document.addEventListener('deck:eject', (e) => {
  const d = /** @type {CustomEvent} */ (e).detail.deck;
  loader.eject(d);
  announce(`Deck ${d} ejected`);
  sessions.scheduleSave();
});
document.addEventListener('deck-seek', (e) => {
  const { deck, time } = /** @type {CustomEvent} */ (e).detail;
  engine.seek(deck, time);
});
document.addEventListener('deck:load', async (e) => {
  const { deck, file } = /** @type {CustomEvent} */ (e).detail;
  announce(`Loading ${file.name} on Deck ${deck}`);
  try {
    const ok = await loader.loadFile(deck, file);
    if (!ok) return;
    const d = store.state.decks[deck];
    announce(`Deck ${deck} loaded: ${d.track?.name}${d.bpm ? `, ${d.bpm} BPM` : ''}`);
    sessions.scheduleSave();
    refreshStorage();
  } catch (err) {
    announceError(`Deck ${deck}: ${humanMessage(err)}`);
  }
});

/** @param {'A'|'B'} d */
async function toggleDeck(d) {
  const s = store.state.decks[d];
  if (s.status !== 'ready') {
    announce(`Deck ${d} has no track loaded`);
    return;
  }
  await engine.toggle(d);
  announce(`Deck ${d} ${store.state.decks[d].playing ? 'playing' : 'paused'}`);
}

/** @param {'A'|'B'} d */
function cueDeck(d) {
  if (store.state.decks[d].status !== 'ready') return;
  const wasPlaying = store.state.decks[d].playing;
  engine.cue(d);
  announce(wasPlaying ? `Deck ${d} back to cue point` : `Deck ${d} cue point set`);
}

let clipAnnounced = 0;
document.addEventListener('meter-clip', (e) => {
  if (!(/** @type {CustomEvent} */ (e).detail.clipping)) return;
  const now = performance.now();
  if (now - clipAnnounced < 10000) return;
  clipAnnounced = now;
  announce('Warning: master level above minus 1 dBFS. The limiter is catching peaks.');
});

document.addEventListener('prompt:submit', async (e) => {
  const { text, source } = /** @type {CustomEvent} */ (e).detail;
  vibe.setText(text);
  vibe.busy = true;
  preview.setBusy();
  announce('Reading the vibe…');
  try {
    const result = await prompts.interpret(text);
    preview.plan = result;
    const n = result.plan.actions.length;
    if (n) announce(`Plan ready: ${n} change${n === 1 ? '' : 's'}. ${result.plan.summary}.`);
    else if (result.plan.suggestions?.length) announce(`I need a bit more detail. Try: ${result.plan.suggestions.join(', ')}.`);
    else announce(`${result.plan.summary}. ${result.plan.notes?.join(' ') ?? ''}`);
    if (source !== sessions.settings.inputMode && (source === 'text' || source === 'voice')) sessions.saveSettings({ inputMode: source });
  } catch (err) {
    preview.plan = null;
    announceError(humanMessage(err));
  } finally {
    vibe.busy = false;
  }
});

document.addEventListener('plan:apply', async (e) => {
  const { plan } = /** @type {CustomEvent} */ (e).detail;
  performance.mark('plan:apply');
  await engine.resume();
  store.dispatch({ type: 'APPLY_PLAN', plan, now: performance.now() });
  preview.setApplied(plan.summary);
  announce(`Plan applied: ${plan.summary}. Press Control Z to undo.`);
  sessions.scheduleSave();
});
document.addEventListener('plan:cancel', () => {
  preview.plan = null;
  announce('Plan cancelled. Nothing changed.');
});

// Warm the on-device model up the first time the user goes to the prompt box.
vibe.addEventListener('focusin', () => prompts.warmUp());

async function toggleVoice() {
  try {
    const text = await voice.toggle();
    if (text) {
      vibe.setText(text);
      vibe.focusInput();
      announce(`Heard: ${text}. Edit it or press Enter to preview the plan.`);
    }
  } catch (err) {
    announceError(humanMessage(err));
  }
}
document.addEventListener('voice:toggle', toggleVoice);

async function refreshPresets() {
  try {
    presetDlg.presets = await sessions.listPresets();
  } catch (err) {
    log('warn', `Preset list failed: ${err}`);
  }
}
byId('presets-btn').addEventListener('click', async () => {
  await refreshPresets();
  presetDlg.open();
});
document.addEventListener('preset:save', async (e) => {
  const { name } = /** @type {CustomEvent} */ (e).detail;
  try {
    await sessions.savePreset(name);
    await refreshPresets();
    announce(`Preset “${name}” saved`);
    refreshStorage();
  } catch (err) {
    announceError(humanMessage(err));
    if (err instanceof StorageQuotaError) onQuota();
  }
});
document.addEventListener('preset:load', async (e) => {
  const p = await sessions.getPreset(/** @type {CustomEvent} */ (e).detail.id);
  if (!p) return;
  store.dispatch({ type: 'LOAD_PRESET', preset: p });
  presetDlg.close();
  announce(`Preset “${p.name}” loaded. Press Control Z to undo.`);
  sessions.scheduleSave();
});
document.addEventListener('preset:delete', async (e) => {
  const { id, name } = /** @type {CustomEvent} */ (e).detail;
  const ok = await confirmAction({ title: `Delete “${name}”?`, message: 'This preset will be removed from this device. This can’t be undone.' });
  if (!ok) return;
  await sessions.deletePreset(id);
  await refreshPresets();
  presetDlg.focusList();
  announce(`Preset “${name}” deleted`);
});

/** @param {any} rec */
async function restoreSession(rec) {
  for (const d of DECKS) if (engine.decks[d].playing) engine.pause(d);
  sessions.begin(rec);
  store.dispatch({ type: 'RESTORE_MIX', mix: { decks: rec.decks, crossfader: rec.mixer?.crossfader, master: rec.mixer?.master } });
  await Promise.all(
    DECKS.map((d) => (rec.decks?.[d]?.track?.hash ? loader.restore(d, rec.decks[d]) : (loader.eject(d), Promise.resolve(false)))),
  );
  store.history.clear();
  const names = DECKS.map((d) => store.state.decks[d].track?.name).filter(Boolean);
  announce(names.length ? `Session restored: ${names.join(' and ')}` : 'Session restored');
}

async function startNewSession() {
  await sessions.save();
  for (const d of DECKS) loader.eject(d);
  sessions.begin();
  store.dispatch({ type: 'RESTORE_MIX', mix: { decks: {}, crossfader: 50, master: 80 } });
  store.history.clear();
  await sessions.save();
}

const sessionsUI = createSessionsUI({
  sessions,
  open: async (rec) => {
    await sessions.save();
    await restoreSession(rec);
    await sessions.save();
  },
  startNew: startNewSession,
  onChange: refreshStorage,
});
byId('sessions-btn').addEventListener('click', () => sessionsUI.show());

function onQuota() {
  announceError('Storage is full. Delete old sessions to free space.');
  sessionsUI.show({ quotaWarning: true });
}
sessions.onQuota = onQuota;
loader.onQuota = onQuota;
sessions.onSaved = refreshStorage;

// Autosave: debounced 1 s after the last mix or deck change.
store.subscribe('mixer', () => sessions.scheduleSave());
store.subscribe('decks', (_v, changed) => {
  if (changed.some((p) => /\.(eq|gainDb|rate|cueAt|track|status)/.test(p))) sessions.scheduleSave();
});

/** @param {any} ai */
function renderAiSettings(ai) {
  const status = byId('set-ai-status');
  const btn = byId('enable-ai-btn');
  const bar = byId('set-ai-progress');
  btn.hidden = !(ai.mode !== 'ai' && (ai.availability === 'downloadable' || ai.availability === 'downloading'));
  bar.hidden = ai.availability !== 'downloading';
  bar.value = ai.progress || 0;
  status.textContent =
    ai.mode === 'ai'
      ? 'On-device AI is on. Prompts are interpreted by the browser’s built-in model and never leave this device.'
      : ai.availability === 'downloadable'
        ? 'Your browser can download an on-device model. Until then, basic mode handles every prompt.'
        : ai.availability === 'downloading'
          ? `Downloading the on-device model… ${Math.round((ai.progress || 0) * 100)}%. Basic mode works meanwhile.`
          : 'Basic mode: a built-in rule-based parser interprets prompts. On-device AI isn’t available in this browser.';
}
/** @param {any} v */
function renderVoiceSettings(v) {
  const labels = {
    ready: 'Voice prompts are ready and run on this device.',
    listening: 'Listening…',
    installing: 'Installing the on-device speech pack…',
  };
  byId('set-voice-status').textContent = /** @type {any} */ (labels)[v.status] ?? v.reason ?? 'Voice prompts are unavailable.';
  byId('install-voice-btn').hidden = v.status !== 'needs-install';
}
byId('settings-btn').addEventListener('click', () => {
  refreshStorage();
  openDialog(byId('settings-dialog'));
});
byId('enable-ai-btn').addEventListener('click', () => prompts.enable());
byId('install-voice-btn').addEventListener('click', () => voice.install());
byId('clear-data-btn').addEventListener('click', async () => {
  const ok = await confirmAction({
    title: 'Clear all local data?',
    message: 'Every stored audio file, preset, session and setting will be deleted from this browser. This can’t be undone.',
    confirmLabel: 'Clear everything',
  });
  if (!ok) return;
  for (const d of DECKS) loader.eject(d);
  clearTimeout(sessions.saveTimer);
  sessions.scheduleSave = () => {};
  try {
    await opfs.clearAll();
    await deleteDatabase();
  } catch (err) {
    log('error', `Clear failed: ${err}`);
  }
  location.reload();
});

byId('help-btn').addEventListener('click', () => openDialog(byId('shortcuts-dialog')));

installShortcuts({
  undo,
  redo,
  focusPrompt: () => vibe.focusInput(),
  voice: toggleVoice,
  help: () => openDialog(byId('shortcuts-dialog')),
  diagnostics: () => {
    renderDiagnostics();
    openDialog(byId('diag-dialog'));
  },
  toggleDeck,
  cue: cueDeck,
});

addEventListener('pagehide', (e) => {
  sessions.save();
  if (e.persisted) engine.suspendForPageHide();
});
addEventListener('pageshow', (e) => {
  if (e.persisted) engine.rebuildAfterPageShow();
});
matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => store.state.ui.theme === 'system' && applyTheme('system', false));

const settings = await sessions.loadSettings();
store.dispatch({ type: 'SET_THEME', theme: settings.theme });
applyTheme(settings.theme, false);
store.dispatch({ type: 'SET_AI', ai: { badgeDismissed: !!settings.dismissedTips?.aiBadge } });
renderAiBadge(store.state.ui.ai);
renderAiSettings(store.state.ui.ai);
renderSave('idle');

prompts.init();
voice.init();
sessions.startClock();
refreshStorage();

try {
  const last = settings.lastSessionId ? await sessions.get(settings.lastSessionId) : null;
  if (last) await restoreSession(last);
  else sessions.begin();
} catch (err) {
  log('warn', `Session restore failed: ${err}`);
  sessions.begin();
}
await workletReady;
performance.mark('boot:end');
performance.measure('boot', 'boot:start', 'boot:end');

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  // When a new version takes over (after an update), reload once so the page runs the new code.
  // Skipped on the very first visit, when there was no previous version.
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    reloading = true;
    sessions.save().finally(() => location.reload());
  });
  navigator.serviceWorker.register('sw.js', { scope: './' }).catch((err) => log('warn', `SW registration failed: ${err}`));
}
