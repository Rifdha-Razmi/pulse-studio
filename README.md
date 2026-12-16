# Pulse Studio

A local-first two-deck audio mixer that runs entirely in the browser. Drop two tracks onto Deck A and Deck B, blend them with a crossfader and 3-band EQ, watch the live spectrum and waveforms, and shape the mix by describing it — *"smoothly transition to a lo-fi rainy night EQ at 90 BPM"*. Audio, presets and sessions stay on your device and the app keeps working offline after the first visit.

Built with semantic HTML, modern CSS and vanilla JavaScript (ES modules). **Zero runtime dependencies**: no frameworks, no libraries, no CDNs, no build step.

**Live app:** https://rifdha-razmi.github.io/pulse-studio/
**Demo video (4 min, captioned):** [docs/demo.mp4](docs/demo.mp4)
**Docs:** [RFC](docs/RFC.md) · [ADRs](docs/) · [Performance](docs/PERF-REPORT.md) · [Accessibility](docs/A11Y-REPORT.md) · [Weekly updates](docs/updates/) · [Evidence](evidence/README.md)

## Run it

Any static file server works. Service Workers and OPFS need `http://localhost` or HTTPS.

```bash
# from the project folder
python -m http.server 8080        # or: npx serve .
# open http://localhost:8080
```

Deploy by pushing the folder to GitHub Pages (HTTPS). The Content Security Policy is set with a `<meta http-equiv>` tag in `index.html` because Pages can't set headers.

Test audio (made for this project, see [docs/AUDIO-CREDITS.md](docs/AUDIO-CREDITS.md)) is in `test-audio/`, including a broken file and an empty file for the error paths.

## Tests (dev only)

```bash
npm test             # unit tests: store, history, fallback parser (12 reference prompts), plan validator, BPM, offline asset list
npm i -D playwright && npx playwright install chromium
npm run test:e2e     # Playwright smoke tests for the P0 journeys
```

## Features

| PRD | Feature | Where |
|---|---|---|
| FR-01 | Drag-and-drop or file picker; WAV, MP3, FLAC, OGG, M4A; size/length checks before decoding | `deck-panel.js`, `audio/track-loader.js` |
| FR-02 | Play, pause, cue, seek (click or arrow keys on the waveform) | `audio/deck.js`, `waveform-view.js` |
| FR-03 | Equal-power crossfader, accessible slider, ≥ 10 ms ramps | `x-fader.js`, `audio/engine.js` |
| FR-04 | 3-band EQ per deck (low shelf 250 Hz, peak 1 kHz, high shelf 4 kHz, ±12 dB) | `eq-knob.js`, `audio/deck.js` |
| FR-05 | Per-deck gain, master volume, limiter, peak meter with CLIP warning above −1 dBFS | `level-meter.js`, `workers/meter.worklet.js` |
| FR-06 | 60 fps spectrum, 64 log-spaced bars, reduced-motion meter | `spectrum-view.js` |
| FR-07 | Scrolling waveform + overview, peaks computed once in a Worker, drawn with OffscreenCanvas | `waveform-view.js`, `workers/waveform.worker.js` |
| FR-08 | Vibe prompt → plan preview → Apply/Cancel → one undo step | `vibe-prompt.js`, `plan-preview.js` |
| FR-09 | Rule-based fallback parser (all 12 reference prompts) | `ai/fallback-parser.js` |
| FR-10 | Undo/redo (100 steps), drags collapse into one step | `store/history.js` |
| FR-11 | Presets and sessions in IndexedDB, delete with confirmation | `storage/idb.js`, `storage/session-service.js` |
| FR-12 | Audio in OPFS; reload restores both decks | `workers/decode.worker.js`, `storage/opfs.js` |
| FR-13 | Offline app shell via Service Worker | `sw.js` |
| FR-14 | Voice prompts (on-device recognition only) | `ai/voice.js` |
| FR-15 | BPM detection + Sync B → A | `audio/bpm.js`, `mixer-strip.js` |
| FR-16 | Timed, cancellable transitions (AudioParam automation) | `audio/engine.js` |
| FR-17 | Light / dark / high-contrast themes with View Transitions | `css/tokens.css` |
| FR-18 | Session history timeline (last 20) | `ui/sessions-ui.js` |
| FR-19 | Installable PWA | `manifest.webmanifest`, `icons/` |

P2 items (stems, WAV export, AI prompt suggestions) are intentionally not built.

## Architecture

```
┌──────────────────────────── MAIN THREAD ─────────────────────────────┐
│  Web Components (UI)   ⇄   Store (Proxy + history)   ⇄   Services    │
│  <deck-panel> <eq-knob>    dispatch / subscribe /        AudioEngine  │
│  <x-fader> <mixer-strip>   undo / redo                   TrackLoader  │
│  <spectrum-view>                                         PromptService│
│  <vibe-prompt> <plan-preview> <preset-dialog>            VoiceService │
│                                                          SessionService│
└──────┬──────────────────────┬──────────────────────┬─────────────────┘
       │ postMessage          │ AudioWorklet port    │ fetch / cache
 decode.worker.js        meter.worklet.js          sw.js
 (OPFS write, peaks, BPM) (peak/RMS ~30 Hz)        (offline shell)
 waveform.worker.js (OffscreenCanvas drawing)
```

Audio graph (built once, reused):

```
Deck A: Source → Trim → EQ low → EQ mid → EQ high → XfadeA ─┐
                                                            ├→ Analyser → Master → Limiter → Meter → out
Deck B: Source → Trim → EQ low → EQ mid → EQ high → XfadeB ─┘
```

One action, end to end: the Deck B high knob gets **→** → `<eq-knob>` emits `knob-change` → `<deck-panel>` dispatches `SET_EQ` → the store records a history patch and notifies in a microtask → the engine's `setTargetAtTime()` moves the BiquadFilter → the knob re-renders and the live region says *"Deck B high, plus 1 decibel"* → the session autosaves 1 s later.

Design decisions: [RFC](docs/RFC.md) · [ADR-001 store](docs/ADR-001.md) · [ADR-002 threads](docs/ADR-002.md) · [ADR-003 storage](docs/ADR-003.md) · [ADR-004 AI + fallback](docs/ADR-004.md)

## Keyboard

| Keys | Action |
|---|---|
| Space | Play / pause the focused deck |
| Q / W | Cue Deck A / Deck B |
| Arrows, Shift+Arrows, Home/End | Adjust the focused knob or slider (seek on a waveform) |
| Enter / double-click | Reset a knob to 0 dB, centre the crossfader |
| Ctrl/⌘+Z, Ctrl/⌘+Shift+Z | Undo / redo |
| Ctrl/⌘+K | Focus the vibe prompt |
| Ctrl/⌘+M | Voice input |
| ? | Shortcuts dialog |
| Ctrl+Shift+D | Diagnostics (vitals, FPS log, error log) |

## Privacy

No network request carries audio, prompts or transcripts. There is no analytics. Prompts go to Chrome's on-device model (`LanguageModel`) or to the built-in parser. Voice uses on-device speech recognition only; if the browser can only recognise speech on a server, the mic is disabled with an explanation. **Settings → Clear all local data** deletes every OPFS file and the IndexedDB database.

## Known limits

- BPM detection is reliable for steady 4/4 music between about 70 and 160 BPM. Faster tracks (e.g. 170 BPM drum & bass) can read as half tempo.
- Tempo changes use `playbackRate`, so pitch changes with tempo (no key lock).
- On-device AI needs Chrome with the Prompt API and a supported device; basic mode handles every prompt otherwise.
- Voice needs Chrome's on-device speech pack (Settings → Install on-device speech). Firefox has no voice input.
- Desktop and tablet only (≥ 768 px), as scoped in the PRD.
- P2 items (FR-20 stem slots, FR-21 WAV export, FR-22 suggestions based on what is loaded) were not built; P0 and P1 are complete.

## Audio credits

- `neon-drive-124bpm.wav` and `rain-keys-90bpm.wav` — synthesised for this project by Rifdha Zainab (own work, free to reuse).
- `broken-file.mp3` and `empty.wav` — own test files for the error paths.

Details: [docs/AUDIO-CREDITS.md](docs/AUDIO-CREDITS.md).
