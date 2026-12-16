# RFC — Pulse Studio architecture

## 1. Problem and goals

Creators want to audition two tracks together, blend them like a DJ and describe the result in plain words, without installing a DAW or uploading unreleased audio. Pulse Studio is a single-page web app that does this entirely on the device: real-time two-deck mixing, a 60 fps visualiser, vibe prompts interpreted by Chrome's on-device model (or a rule-based parser), full undo, local persistence and offline use. It is built with no framework and no runtime dependency, to the WCAG 2.2 AA bar and the Core Web Vitals budgets in PRD §5.

## 2. Architecture

Five layers, each talking only to its neighbours:

| Layer | Modules |
|---|---|
| UI (Web Components) | `components/*.js` (shadow DOM, constructable stylesheets, AbortController cleanup), `ui/*.js` for light-DOM dialogs, status bar and shortcuts |
| Store | `store/store.js` (Proxy, microtask batching), `store/history.js` (patch-based undo), `store/actions.js` (state shape + handlers) |
| Services | `audio/engine.js`, `audio/deck.js`, `audio/track-loader.js`, `ai/prompt-service.js`, `ai/voice.js`, `storage/session-service.js` |
| Background threads | `workers/decode.worker.js` (OPFS, peaks, BPM), `workers/waveform.worker.js` (OffscreenCanvas), `workers/meter.worklet.js` (levels) |
| Platform | `sw.js`, `manifest.webmanifest` |

Components never import the engine. They dispatch store actions (mix parameters) or emit DOM events (`deck:load`, `deck:play`, `deck:cue`, `deck:eject`, `deck-seek`, `prompt:submit`, `plan:apply`, `plan:cancel`, `voice:toggle`, `preset:*`) that `main.js` routes to services. Per-frame data (playhead positions, levels, spectrum) is published by the engine on a small `telemetry` object in `app-context.js`, so it never churns the store.

### Thread message protocol

| Direction | Message |
|---|---|
| main → decode worker | `{ type: "STORE", id, file }` → `{ type: "STORED", id, hash, existed }` |
| main → decode worker | `{ type: "ANALYSE", id, hash, channels: Float32Array[], sampleRate }` (transferred) → `{ type: "ANALYSED", id, peaks, bucketsPerSec, bpm }` (transferred) |
| main → decode worker | `{ type: "PEAKS_GET", id, hash }` → `{ type: "PEAKS", id, peaks \| null, bucketsPerSec, bpm }` |
| main → decode worker | `{ type: "DELETE", id, hash }` → `{ type: "DELETED", id }` |
| any error | `{ type: "ERROR", id, name, message }` |
| main → waveform worker | `INIT {canvas}`, `RESIZE`, `PEAKS`, `CLEAR`, `TRANSPORT {playing, position, rate, at}`, `CUE`, `COLORS`, `PAUSE` |
| meter worklet → main | `{ peakL, peakR, rmsL, rmsR }` at ~30 Hz |

## 3. State shape

```js
{
  decks: {
    A: {
      status: 'empty' | 'loading' | 'ready' | 'error',
      track: { name, hash, duration, size, type } | null,
      error: '',            // human message shown on the deck
      progress: 0,          // 0..1 while loading
      playing: false,
      cueAt: 0,             // seconds
      eq: { low: 0, mid: 0, high: 0 },   // dB, ±12
      gainDb: 0,            // −24..+6
      rate: 1,              // playbackRate (tempo), 0.5..2
      bpm: null,            // detected original BPM
    },
    B: { /* same */ },
  },
  mixer: {
    crossfader: 50,         // 0 = A, 100 = B
    master: 80,             // percent
    transition: null,       // { from, to, durationSec, startedAt, id } while a timed crossfade runs
  },
  ui: {
    theme: 'system' | 'dark' | 'light' | 'contrast',
    ai: { mode: 'basic' | 'ai', availability, progress, badgeDismissed },
    voice: { status, reason, transcript },
    save: 'idle' | 'saving' | 'saved' | 'error',
  },
}
```

Undoable actions: `SET_EQ`, `SET_GAIN`, `SET_CROSSFADER`, `SET_MASTER`, `SYNC_TEMPO`, `APPLY_PLAN`, `CANCEL_TRANSITION`, `LOAD_PRESET`. Transport, loading and UI actions are not recorded.

## 4. Key risks

| Risk | Mitigation in this build |
|---|---|
| On-device model not available | Fallback parser was built first and passes all 12 reference prompts; P0 never depends on AI. |
| AudioWorklet setup fails | Main-thread meter fallback reading the AnalyserNode (`engine.startFallbackMeter`). |
| Clicks and pops | Every parameter change uses `setTargetAtTime` (12–15 ms); play/stop/seek use 6 ms declick ramps. |
| Main-thread jank | Decoding runs on the browser's decoder thread; peaks, BPM, hashing and OPFS writes run in a Worker with transferred buffers; waveform drawing uses OffscreenCanvas. |
| Layout shift on load | Space reserved for custom elements before they upgrade (`:not(:defined)` sizes). |

## 5. Browser support findings

| Capability | Chrome 148+ | Firefox | Safari |
|---|---|---|---|
| Mixing, EQ, visualiser, persistence | Full | Full | Full |
| On-device AI | `LanguageModel` when the device qualifies | Fallback parser | Fallback parser |
| Voice | On-device recognition (`processLocally`) after installing the speech pack | Hidden/disabled (no SpeechRecognition) | Disabled: no on-device guarantee, so the privacy rule wins |
| OffscreenCanvas waveform | Full | Full | Full (17+); main-thread fallback otherwise |
| View Transitions | Full | Skipped when absent | Full |
| PWA install | Full | N/A | Add to Dock |

Re-check each row against MDN and caniuse when you start, and update this table.

## 6. Open questions for the mentor

1. The plan schema adds `"center"` as a crossfade target (for reference prompt 10, "Blend both tracks evenly") and an optional `suggestions` array (for prompt 12). Both are documented in ADR-004. OK to keep?
2. Voice is strictly on-device. Safari therefore has no voice input. Is that the right trade-off against the privacy rule?
3. The waveform element is exposed as a position slider (seekable by keyboard) rather than `role="img"`. Is that acceptable for the canvas rule?
