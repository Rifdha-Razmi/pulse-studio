// @ts-check
/**
 * Global error capture into an in-memory ring buffer (last 200 entries),
 * plus Core Web Vitals measured in-app with PerformanceObserver.
 */

const MAX = 200;
/** @type {{ time: number, kind: string, message: string }[]} */
const ring = [];

/** @param {string} kind @param {string} message */
export function log(kind, message) {
  ring.push({ time: Date.now(), kind, message: String(message).slice(0, 500) });
  if (ring.length > MAX) ring.shift();
}

export const getLog = () => ring.slice();
export const clearLog = () => {
  ring.length = 0;
};

export function installGlobalHandlers() {
  addEventListener('error', (e) => log('error', e.error?.stack || e.message));
  addEventListener('unhandledrejection', (e) => {
    const r = e.reason;
    log('unhandledrejection', r?.stack || r?.message || String(r));
  });
}

export const vitals = {
  /** @type {number[]} interaction durations (ms), one per interactionId */
  interactions: [],
  cls: 0,
  lcp: 0,
};

/** p-th percentile of an array. @param {number[]} arr @param {number} p */
export function percentile(arr, p) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const i = Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1);
  return s[Math.max(0, i)];
}

export function observeVitals() {
  if (typeof PerformanceObserver === 'undefined') return;
  const supported = PerformanceObserver.supportedEntryTypes || [];
  /** @type {Map<number, number>} */
  const byInteraction = new Map();

  if (supported.includes('event')) {
    new PerformanceObserver((list) => {
      for (const e of /** @type {any[]} */ (list.getEntries())) {
        if (!e.interactionId) continue;
        const prev = byInteraction.get(e.interactionId) || 0;
        if (e.duration > prev) byInteraction.set(e.interactionId, e.duration);
      }
      vitals.interactions = [...byInteraction.values()].slice(-500);
    }).observe(/** @type {any} */ ({ type: 'event', buffered: true, durationThreshold: 16 }));
  }

  if (supported.includes('layout-shift')) {
    let sessionValue = 0;
    let sessionStart = 0;
    let lastTime = 0;
    new PerformanceObserver((list) => {
      for (const e of /** @type {any[]} */ (list.getEntries())) {
        if (e.hadRecentInput) continue;
        if (e.startTime - lastTime > 1000 || e.startTime - sessionStart > 5000) {
          sessionValue = 0;
          sessionStart = e.startTime;
        }
        sessionValue += e.value;
        lastTime = e.startTime;
        vitals.cls = Math.max(vitals.cls, sessionValue);
      }
    }).observe({ type: 'layout-shift', buffered: true });
  }

  if (supported.includes('largest-contentful-paint')) {
    new PerformanceObserver((list) => {
      const entries = list.getEntries();
      const last = entries[entries.length - 1];
      if (last) vitals.lcp = last.startTime;
    }).observe({ type: 'largest-contentful-paint', buffered: true });
  }
}
