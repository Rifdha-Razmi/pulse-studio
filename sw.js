// Pulse Studio Service Worker — offline app shell.
// Cache-first for versioned static assets; network-first for index.html; old caches deleted on activate.
// It never caches or sends user audio, prompts or transcripts (those stay in OPFS / IndexedDB).

const VERSION = 'v1.0.17';
const CACHE = `pulse-shell-${VERSION}`;
const ASSETS = [
  './',
  'index.html',
  'manifest.webmanifest',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'css/base.css',
  'css/components.css',
  'css/layout.css',
  'css/main.css',
  'css/overrides.css',
  'css/reset.css',
  'css/tokens.css',
  'css/utilities.css',
  'js/ai/fallback-parser.js',
  'js/ai/prompt-service.js',
  'js/ai/schema.js',
  'js/ai/voice.js',
  'js/app-context.js',
  'js/audio/bpm.js',
  'js/audio/deck.js',
  'js/audio/engine.js',
  'js/audio/track-loader.js',
  'js/components/deck-panel.js',
  'js/components/eq-knob.js',
  'js/components/level-meter.js',
  'js/components/mixer-strip.js',
  'js/components/plan-preview.js',
  'js/components/preset-dialog.js',
  'js/components/shared-styles.js',
  'js/components/spectrum-view.js',
  'js/components/vibe-prompt.js',
  'js/components/waveform-view.js',
  'js/components/x-fader.js',
  'js/main.js',
  'js/render/waveform-renderer.js',
  'js/storage/idb.js',
  'js/storage/opfs.js',
  'js/storage/session-service.js',
  'js/store/actions.js',
  'js/store/history.js',
  'js/store/store.js',
  'js/ui/confirm.js',
  'js/ui/sessions-ui.js',
  'js/ui/shell.js',
  'js/ui/shortcuts.js',
  'js/util/announce.js',
  'js/util/diagnostics.js',
  'js/util/errors.js',
  'js/workers/decode.worker.js',
  'js/workers/meter.worklet.js',
  'js/workers/waveform.worker.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      // cache: 'reload' skips the browser's HTTP cache, so a new version never stores stale files.
      .then((cache) => cache.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('pulse-shell-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Network-first for the document so updates arrive; fall back to the cached shell offline.
  if (req.mode === 'navigate' || url.pathname.endsWith('/index.html') || url.pathname.endsWith('/')) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put('index.html', copy));
          }
          return res;
        })
        .catch(() => caches.match('index.html', { ignoreSearch: true })),
    );
    return;
  }

  // Cache-first for static assets.
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});
