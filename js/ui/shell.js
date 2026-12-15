// @ts-check
/**
 * Light-DOM shell: top bar, status bar, native dialogs (sessions, shortcuts, settings, diagnostics), theme.
 */
import { deepActive } from './confirm.js';
import { telemetry } from '../app-context.js';
import { vitals, percentile, getLog, clearLog } from '../util/diagnostics.js';
import { storageEstimate, formatBytes } from '../storage/session-service.js';

/** @param {string} id */
export const byId = (id) => /** @type {any} */ (document.getElementById(id));

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Run a DOM update inside a View Transition when supported and motion is allowed.
 * @param {() => void} update
 */
export function withTransition(update) {
  const d = /** @type {any} */ (document);
  if (typeof d.startViewTransition === 'function' && !reducedMotion()) d.startViewTransition(update);
  else update();
}

/**
 * Open a native dialog modally and return focus to the opener on close.
 * @param {HTMLDialogElement} dlg @param {{ transition?: boolean }} [opts]
 */
export function openDialog(dlg, opts = {}) {
  if (dlg.open) return;
  const opener = deepActive();
  dlg.addEventListener('close', () => opener?.isConnected && opener.focus(), { once: true });
  if (opts.transition) withTransition(() => dlg.showModal());
  else dlg.showModal();
}

export function wireDialogCloseButtons() {
  for (const btn of document.querySelectorAll('dialog [data-close]')) {
    btn.addEventListener('click', () => /** @type {HTMLDialogElement} */ (btn.closest('dialog')).close());
  }
  // Clicking the backdrop closes non-confirm dialogs.
  for (const dlg of document.querySelectorAll('dialog.dlg:not(#confirm-dialog)')) {
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg) /** @type {HTMLDialogElement} */ (dlg).close();
    });
  }
}

const THEME_COLORS = { dark: '#0e120f', light: '#f6f9f6', contrast: '#000000' };

/** @param {string} theme @param {boolean} animate */
export function applyTheme(theme, animate) {
  const root = document.documentElement;
  const update = () => {
    if (theme === 'system') delete root.dataset.theme;
    else root.dataset.theme = theme;
    const resolved =
      theme !== 'system'
        ? theme
        : matchMedia('(prefers-contrast: more)').matches
          ? 'contrast'
          : matchMedia('(prefers-color-scheme: light)').matches
            ? 'light'
            : 'dark';
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLORS[/** @type {'dark'} */ (resolved)]);
  };
  if (animate) withTransition(update);
  else update();
  byId('theme-select').value = theme;
}

/** @param {any} ai */
export function renderAiBadge(ai) {
  const badge = byId('ai-badge');
  const text = byId('ai-badge-text');
  badge.dataset.mode = ai.mode === 'ai' ? 'ai' : ai.availability === 'downloading' ? 'downloading' : 'basic';
  if (ai.mode === 'ai') text.textContent = 'Smart prompts: on-device AI';
  else if (ai.availability === 'downloading') text.textContent = ai.progress ? `Smart prompts: downloading model ${Math.round(ai.progress * 100)}%` : 'Smart prompts: model downloading in Chrome…';
  else text.textContent = 'Smart prompts: basic mode';
  byId('ai-badge-wrap').hidden = !!ai.badgeDismissed && ai.mode !== 'ai';
}

const SAVE_TEXT = { idle: 'Not saved yet', saving: 'Saving…', saved: 'Saved on this device', error: 'Couldn’t save — check storage' };
/** @param {'idle'|'saving'|'saved'|'error'} s */
export function renderSave(s) {
  const el = byId('save-state');
  el.dataset.state = s;
  el.textContent = SAVE_TEXT[s];
}

/** Numeric levels as text (canvas alternative), ~4 Hz. */
export function startLevelText() {
  const el = byId('levels-text');
  setInterval(() => {
    const l = telemetry.levels;
    const pk = Math.max(l.peakL, l.peakR);
    const rms = Math.max(l.rmsL, l.rmsR);
    const f = (/** @type {number} */ v) => (Number.isFinite(v) ? v.toFixed(1) : '−∞');
    el.textContent = `Master peak ${f(pk)} dBFS · RMS ${f(rms)}`;
    el.dataset.clip = pk > -1 ? 'true' : 'false';
  }, 250);
}

let storageTimer = 0;
/** Refresh header storage usage (throttled). */
export function refreshStorage() {
  clearTimeout(storageTimer);
  storageTimer = window.setTimeout(async () => {
    const e = await storageEstimate();
    const meter = byId('storage-meter');
    meter.value = e.quota ? e.usage / e.quota : 0;
    byId('storage-text').textContent = e.quota ? `${formatBytes(e.usage)} of ${formatBytes(e.quota)}` : 'Unavailable';
    byId('set-storage-status').textContent = e.quota
      ? `${formatBytes(e.usage)} used of ${formatBytes(e.quota)} available. ${e.persisted ? 'Protected from automatic clean-up.' : 'The browser may clear it if space runs low.'}`
      : 'Storage estimate unavailable in this browser.';
  }, 300);
}

let vitalsTimer = 0;
export function renderDiagnostics() {
  const dl = byId('vitals-list');
  const fill = () => {
    const n = Math.min(telemetry.frameCount, telemetry.frameTimes.length);
    const frames = Array.from(telemetry.frameTimes.slice(0, n)).filter((v) => v > 0 && v < 1000);
    const avg = frames.length ? frames.reduce((a, b) => a + b, 0) / frames.length : 0;
    const rows = [
      ['INP (p75)', vitals.interactions.length ? `${Math.round(percentile(vitals.interactions, 75))} ms` : 'no interactions yet', 'budget < 100 ms'],
      ['CLS', vitals.cls.toFixed(3), 'budget < 0.05'],
      ['LCP', vitals.lcp ? `${Math.round(vitals.lcp)} ms` : '—', 'budget < 2000 ms'],
      ['Visualiser FPS', avg ? `${(1000 / avg).toFixed(1)} avg · p95 frame ${percentile(frames, 95).toFixed(1)} ms` : 'play a deck to measure', 'budget ≥ 58 fps'],
      ['Interactions measured', String(vitals.interactions.length), ''],
    ];
    dl.replaceChildren(
      ...rows.map(([k, v, b]) => {
        const div = document.createElement('div');
        const dt = document.createElement('dt');
        dt.textContent = k;
        const dd = document.createElement('dd');
        dd.textContent = v;
        if (b) {
          const s = document.createElement('small');
          s.textContent = ` (${b})`;
          dd.append(s);
        }
        div.append(dt, dd);
        return div;
      }),
    );
    const log = byId('error-log');
    const entries = getLog();
    log.replaceChildren(
      ...(entries.length
        ? entries
            .slice()
            .reverse()
            .map((e) => {
              const li = document.createElement('li');
              li.textContent = `${new Date(e.time).toLocaleTimeString()} [${e.kind}] ${e.message}`;
              return li;
            })
        : [Object.assign(document.createElement('li'), { textContent: 'No errors recorded.' })]),
    );
  };
  fill();
  clearInterval(vitalsTimer);
  vitalsTimer = window.setInterval(fill, 1000);
  byId('diag-dialog').addEventListener('close', () => clearInterval(vitalsTimer), { once: true });
}

export function wireDiagnostics() {
  byId('clear-log-btn').addEventListener('click', () => {
    clearLog();
    renderDiagnostics();
  });
  byId('fps-record-btn').addEventListener('click', () => recordFrames());
}

/** Record 60 s of requestAnimationFrame frame times and download a CSV (evidence: w2-fps-log.csv). */
function recordFrames() {
  const btn = byId('fps-record-btn');
  const status = byId('fps-record-status');
  btn.disabled = true;
  const times = new Float64Array(60 * 240);
  let n = 0;
  const start = performance.now();
  let last = start;
  const step = (/** @type {number} */ t) => {
    if (n < times.length) times[n++] = t - last;
    last = t;
    const elapsed = t - start;
    status.textContent = `Recording… ${Math.ceil(60 - elapsed / 1000)} s`;
    if (elapsed < 60000) requestAnimationFrame(step);
    else finish();
  };
  const finish = () => {
    const ft = Array.from(times.slice(1, n));
    const avg = ft.reduce((a, b) => a + b, 0) / ft.length;
    const dropped = ft.filter((v) => v > 16.7 * 1.5).length;
    const lines = ['frame,frame_time_ms'];
    ft.forEach((v, i) => lines.push(`${i + 1},${v.toFixed(3)}`));
    lines.push('', `# frames,${ft.length}`, `# average_ms,${avg.toFixed(3)}`, `# average_fps,${(1000 / avg).toFixed(2)}`, `# p95_ms,${percentile(ft, 95).toFixed(3)}`, `# dropped_frames,${dropped}`);
    const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: 'w2-fps-log.csv' });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    status.textContent = `Done: ${(1000 / avg).toFixed(1)} fps average, ${dropped} dropped.`;
    btn.disabled = false;
  };
  requestAnimationFrame(step);
}
