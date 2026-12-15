# Evidence

Captured on the developer's laptop: Chrome 158.0.8127.108, Windows 11, Intel Iris Xe (hardware accelerated), 60 Hz display.

| File | What it shows | PRD |
|---|---|---|
| `w4-vitals.png` | In-app vitals: final build: INP p75 64 ms, CLS 0.000, LCP 472 ms, 60.0 fps (p95 16.9 ms, 1 dropped in 60 s), no errors | §5.1 budgets |
| `w2-main-thread.png` | Performance panel, 60 s with both decks playing: Main track visible, 0 tasks over 50 ms (longest 18.6 ms) | §5.1 long tasks |
| `w4-heap-compare.png` | Heap snapshots before and after 10 load/eject cycles: 10.1 MB → 10.4 MB (+3 %, budget ≤ 10 %); 0 detached DOM nodes | §5.2 memory |
| `w4-deps.png` | Network panel (Incognito, no extensions) with the Domain column: every request is `localhost`, served by the Service Worker | §5.4 privacy, zero deps |
| `w4-axe.png` | axe DevTools (axe-core 4.13, WCAG 2.1 AA) scan with both decks loaded: 0 issues (0 critical, 0 serious, 0 moderate, 0 minor) | §5.x accessibility |
| `w4-keyboard.mp4` | Keyboard-only walkthrough (no mouse): skip link, load, play/cue, knobs, crossfader, Ctrl+K prompt → Apply, undo/redo, shortcuts dialog | §H accessibility |
| `w4-lighthouse.html` | Lighthouse 13.5 report (desktop, Incognito): Performance 99, Accessibility 100; FCP 0.6 s, LCP 1.0 s, TBT 0 ms, CLS 0 | §H, §5.1 |
| `w4-network.har` | Network log of reload + file load + prompt: 52 requests, all GET to `localhost:8080`, no third-party or analytics requests | §5.4 privacy |
| `w4-trace.json.gz` | The exported Performance trace behind that screenshot (open in DevTools → Performance → Load profile) | §H vitals |
| `w2-fps-log.csv` | 60 s frame-time log recorded with both decks playing | Visualiser ≥ 58 fps |
| `w4-nvda.png` | NVDA Speech Viewer for the 5 screen-reader steps (knob, arrow, crossfader, plan ready, broken file) — all announced as expected | §H accessibility |
| `w4-offline.mp4` | DevTools Network set to Offline → reload → app loads → session opened from history → play, crossfade and a prompt, all offline | §H offline |
| `w4-offline.png` | Network set to Offline: every asset served by the Service Worker, load 596 ms | FR-13 |
| `w4-install.png` | Installed PWA window, both decks playing | FR-19 |
| `w3-errors/broken-file.png` | Corrupted file: error on Deck B only, Deck A unaffected | §2.5 errors |
| `w3-ai-on.png` | Prompt "Smoothly transition to a lo-fi rainy night EQ at 90 BPM" answered by Chrome's on-device AI (Gemini Nano): 5 actions, 80 % sure. On this laptop's Intel Iris Xe the model took 52 s, so this capture was taken with the timeout temporarily raised to 90 s; the shipped app uses 20 s and then answers in basic mode | §H AI + fallback |
| `w3-ai-off.png` | The same prompt answered by the rule-based basic mode in 18 ms: crossfade to B, Deck B bass and treble, 90 BPM | §H AI + fallback |
| `w3-errors/file-too-large.png` | A 201 MB file is rejected before decoding with the size in words; Deck A keeps playing | §2.5 file too large |
| `w3-errors/empty-file.png` | A zero-byte .wav shows the inline "We couldn't read this file…" error on Deck B only | §2.5 corrupted file |
| `w3-errors/renamed-text-file.png` | A text file renamed to .mp3 shows the same inline error; Deck A unaffected | §2.5 corrupted file |
| `w3-errors/ambiguous-prompt.png` | "Make it better" → suggestion chips (Warmer, Brighter, Slower, More bass) instead of a guess | §2.5 ambiguous prompt |
| `w3-errors/ai-unsupported-basic-mode.png` | No LanguageModel in the browser → "Smart prompts: basic mode" badge; the reference prompt still gets a full plan | §2.5 AI not supported |
| `w3-errors/no-speech-support.png` | No on-device speech recognition → mic disabled with the reason shown under the prompt; text prompts keep working | §2.5 no speech support |
| `w4-theme-dark.png`, `w4-theme-light.png`, `w4-theme-contrast.png` | The three themes with both decks playing | LO-8, FR-17 |
| `w3-ai-fallback.png` | On-device AI available but slower than 20 s on this GPU → basic mode answered, with a visible note | FR-08/09, ADR-004 |
| `w4-console-clean.png` | Incognito console: no errors | Quality |
| `w4-gpu-status.png` | chrome://gpu: Canvas, Compositing, Rasterization hardware accelerated | Perf context |
| `w4-chrome-version.png` | chrome://version: Chrome 158.0.8127.108, Windows 11 | Naming rule |
| `w4-unit-tests.txt` | `npm test` output | Tests |
| `w4-e2e-tests.txt` | `npm run test:e2e` output (headless Chromium) | Tests |

**Names that differ from the PRD list:** `w4-trace.json` is stored compressed as `w4-trace.json.gz` (186 MB uncompressed, over GitHub's 100 MB file limit); `w4-tests.txt` is split into `w4-unit-tests.txt` and `w4-e2e-tests.txt`; axe DevTools (free version) has no JSON export, so `w4-axe.json` is the screenshot `w4-axe.png`.

The `w3-errors/*` screenshots (except `broken-file.png`) and the three theme screenshots were captured with Chromium 158.0.8127.88 (Playwright, 1600 × 900) against the v1.0 build, so the unhappy paths could be triggered on purpose (a 201 MB file, a browser without the Prompt API or on-device speech). Offline on a first visit shows the browser's own offline page, which the PRD accepts.
