# Performance report

Budgets from PRD §5.1. **Chrome evidence** was measured on the developer's laptop: Chrome 158.0.8127.108, Windows 11, Intel Iris Xe (hardware acceleration on), 60 Hz display, on mains power, Chrome tab, both decks playing, no AI prompt running. The **Dev measurement** column is from headless Chromium during development, for comparison.

| Budget | Target | Dev measurement | Chrome evidence |
|---|---|---|---|
| INP (p75) | < 100 ms | 56 ms (max 80 ms) over 20 knob changes during two-deck playback | **64 ms** over 26 interactions — `w4-vitals.png` |
| CLS | < 0.05 | 0.000–0.009 at 820–1920 px widths (space reserved for components before they upgrade) | **0.000** — `w4-vitals.png` |
| LCP | < 2.0 s cold / < 1.0 s SW | 240 ms (localhost) | **472 ms** (Service Worker) — `w4-vitals.png` |
| Visualiser | ≥ 58 fps | 59.6 fps average, p95 frame 16.8 ms, 15 s, both decks playing | **60.0 fps** average, p95 frame 16.9 ms, 1 dropped frame in 60 s — `w2-fps-log.csv` |
| Long tasks during playback | 0 > 50 ms | 0 in 15 s of playback with knob changes | **0** tasks over 50 ms in 60 s (longest 18.6 ms) — `w2-main-thread.png`, `w4-trace.json.gz` |
| Lighthouse (desktop, Incognito) | Performance ≥ 95, Accessibility = 100 | Performance 100, Accessibility 100 | **Performance 99, Accessibility 100** (FCP 0.6 s, LCP 1.0 s, TBT 0 ms, CLS 0) — `w4-lighthouse.html` |
| JS shipped (gzip) | ≤ 100 KB | 82.6 KB (each module gzipped separately) | |
| CSS shipped (gzip) | ≤ 25 KB | 6.7 KB (component styles live inside the JS modules) | |
| Runtime dependencies | 0 | 0 (`package.json` has no dependencies; only same-origin requests) | `w4-deps.png` |

## What it took to meet the budgets on a mid-range laptop
The first measurement on the Iris Xe laptop was FPS 46 and INP 176 ms. testufo.com ran at 60 fps on the same machine, so the gap was in the app. Switching parts off one at a time in a 4× CPU-throttled trace showed the spectrum canvas caused about 90 % of the per-frame commit work. Changes:
- Spectrum drawn at half resolution and scaled up with `image-rendering: pixelated` (hard-edged bars look the same; a quarter of the pixels uploaded per frame).
- Level meter: the registered `--level` property drives a `transform`, and the transform transition runs on the compositor, so the meter animates smoothly without main-thread work.
- No `background-attachment: fixed`; no `backdrop-filter` blur behind dialogs (blurring live canvases is costly).
- `contain: layout paint style` on each panel; the deck panel skips DOM writes when nothing changed.
- The on-device AI warm-up runs only when the prompt box is focused, not at page load.
- Fixed a bug where pausing the waveform worker (window hidden) threw "Illegal invocation".

- Waveforms draw every frame (FR-02). Under sustained load (30 slow frames in a row) they draw every other frame for 10 s, like the spectrum's bar reduction in PRD 2.5.

Result (final build, both decks playing, 60 s frame log, no AI prompt during the capture): FPS 46 → 60.0 (p95 16.9 ms, 1 dropped frame), INP 176 → 64 ms, LCP 472 ms.

Known limit: while an on-device AI prompt is running, the model uses the same GPU, so FPS and INP drop for that moment (measured: about 49 fps average over a minute that included one 20 s AI attempt). Measure budgets without an AI prompt running. On this laptop the model needs more than 20 s per reply, so the app falls back to basic mode (see ADR-004).

## How the budgets are met
- **No main-thread decode/analysis**: decoding uses the browser's decoder thread; peaks, BPM, hashing and OPFS writes run in a Worker with transferred buffers; peaks are cached so reloads skip analysis.
- **Visualiser**: one `getByteFrequencyData()` per frame into a pre-allocated `Uint8Array`; 64 log-spaced bars from precomputed bin edges; no allocations or layout reads in the loop; bar count drops to 32 after 30 slow frames; rendering pauses when the tab is hidden and stops when nothing is playing.
- **Waveforms** draw in Workers via OffscreenCanvas.
- **Input**: pointer moves are throttled to rAF; announcements are throttled; store notifications are batched per microtask.
- **CLS**: `:not(:defined)` size reservations, fixed-height waveform stage and status bar items.
- **Audio latency**: `AudioContext({ latencyHint: "interactive" })`.

## Memory
- Ejecting a deck releases its `AudioBuffer`, peaks and source nodes; finished `AudioBufferSourceNode`s are disconnected in `onended`; the duration probe revokes its object URL.
- Components remove every listener, observer, rAF loop and store subscription through one `AbortController` in `disconnectedCallback`.
- Run the 10 load/unload heap comparison (`w4-heap-compare.png`) to confirm heap returns within 10 % of baseline.

## In-app measurement
Press **Ctrl+Shift+D** for the Diagnostics dialog: INP p75, CLS, LCP, visualiser FPS, the error ring buffer, and a button that records 60 s of frame times as `w2-fps-log.csv`.
