// @ts-check
/**
 * Live-region announcer. One polite region for values and plans, one assertive region for errors.
 * Slider announcements are debounced to at most one every 300 ms (trailing edge keeps the latest value).
 */

/** @type {HTMLElement | null} */
let politeEl = null;
/** @type {HTMLElement | null} */
let assertiveEl = null;
/** @type {Map<string, { timer: number, last: number, msg: string }>} */
const throttles = new Map();
const MIN_GAP = 300;

/** @param {HTMLElement} polite @param {HTMLElement} assertive */
export function initAnnouncer(polite, assertive) {
  politeEl = polite;
  assertiveEl = assertive;
}

/** @param {HTMLElement | null} el @param {string} msg */
function write(el, msg) {
  if (!el) return;
  // Clearing first makes repeated identical messages announce again.
  el.textContent = '';
  requestAnimationFrame(() => {
    el.textContent = msg;
  });
}

/**
 * Polite announcement. Pass a key to throttle a stream of messages (e.g. one slider).
 * @param {string} msg
 * @param {string} [key]
 */
export function announce(msg, key) {
  if (!key) {
    write(politeEl, msg);
    return;
  }
  const now = performance.now();
  let t = throttles.get(key);
  if (!t) {
    t = { timer: 0, last: 0, msg };
    throttles.set(key, t);
  }
  t.msg = msg;
  const wait = MIN_GAP - (now - t.last);
  if (wait <= 0 && !t.timer) {
    t.last = now;
    write(politeEl, msg);
    return;
  }
  if (t.timer) return;
  const entry = t;
  entry.timer = window.setTimeout(() => {
    entry.timer = 0;
    entry.last = performance.now();
    write(politeEl, entry.msg);
  }, Math.max(wait, 0));
}

/** Assertive announcement for errors. @param {string} msg */
export function announceError(msg) {
  write(assertiveEl, msg);
}

/**
 * "plus 3 decibels", "minus 1.5 decibels", "0 decibels"
 * @param {number} db
 */
export function dbText(db) {
  if (db === 0) return '0 decibels';
  const abs = Math.abs(db);
  const unit = abs === 1 ? 'decibel' : 'decibels';
  return `${db > 0 ? 'plus' : 'minus'} ${abs} ${unit}`;
}

/** "1 minute 5 seconds" @param {number} sec */
export function spokenTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  const parts = [];
  if (m) parts.push(`${m} minute${m === 1 ? '' : 's'}`);
  parts.push(`${r} second${r === 1 ? '' : 's'}`);
  return parts.join(' ');
}

/** "3:05" @param {number} sec */
export function clockTime(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
