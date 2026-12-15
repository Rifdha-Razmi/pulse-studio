# Accessibility report — WCAG 2.2 AA

Status: checked on Chrome 158 / Windows 11 — Lighthouse Accessibility 100, axe DevTools 0 issues, keyboard-only walkthrough and NVDA screen reader. Evidence files are linked in each section.

## What is implemented

| Criterion | How Pulse Studio meets it |
|---|---|
| 1.4.3 Contrast | Every text/background token pair is ≥ 4.5:1 in all three themes (table below, computed from the oklch tokens). |
| 1.4.11 Non-text contrast | Knob tracks, fader edge and focus ring are ≥ 3:1 against their backgrounds (table below). |
| 2.1.1 / 2.1.2 Keyboard, no trap | Every control is a native button/input or a custom `role="slider"` with full key support. Dialogs are native `<dialog>` opened with `showModal()`; Esc closes them and focus returns to the opener. |
| 2.4.1 Bypass blocks | "Skip to mixer" is the first focusable element. Landmarks: `header`, `nav`, `main`, two deck `section`s with `aria-labelledby`, `aside`, `footer`. |
| 2.4.7 / 2.4.11 Focus visible, not obscured | 3 px `:focus-visible` ring in a dedicated `--color-focus` token; no sticky panels. |
| 2.5.7 Dragging movements | Knobs: click on the ring to jump, or keys. Crossfader: click on the track, keys, Enter/double-click to centre. |
| 2.5.8 Target size | All interactive targets ≥ 24×24 CSS px (buttons 32–52 px, chips 30 px). |
| 4.1.2 Name, role, value | Knobs, crossfader and waveforms set `role="slider"`, `aria-valuemin/max/now` and human `aria-valuetext` ("plus 3 decibels", "40 percent toward Deck B", "1 minute 5 seconds of 3 minutes 20 seconds"). |
| 4.1.3 Status messages | One polite live region (values, plans, loads, saves) and one assertive region (errors). Slider announcements are throttled to one per 300 ms. |
| 2.3.3 Animation from interactions | `prefers-reduced-motion`: the spectrum becomes a 10 fps level meter, view transitions and animations are skipped. |
| Not colour alone | The meter shows the word **CLIP**; plan items, errors and save state all have text. |
| Canvas | The spectrum `<canvas>` has `role="img"` and a label; numeric levels are also shown as text in the status bar. The waveform canvases sit inside a seekable `role="slider"` (RFC open question 3). |

## Automated results

- **Lighthouse Accessibility: 100** (desktop, Incognito, Chrome 158) — `evidence/w4-lighthouse.html`.

## Keyboard walkthrough (to record as `w4-keyboard.mp4`)

1. Tab → "Skip to mixer" → Enter.
2. Tab to Deck A **Choose file** → Enter → pick a file. The live region announces the load and BPM.
3. Space plays Deck A (focus inside the deck). Tab to the Low knob → ↑ ↑ → "Deck A low, plus 2 decibels".
4. Tab to the crossfader → → → "Crossfader, 52 percent toward Deck B".
5. Ctrl+K → type "make it warmer" → Enter → Tab to **Apply** → Enter → "Plan applied…". Ctrl+Z undoes it.
6. ? opens the shortcuts dialog; Esc closes it and focus returns.

## Screen-reader notes

Tested with NVDA (Speech Viewer) in Chrome 158 on Windows 11, keyboard only. Evidence: `evidence/w4-nvda.png`. VoiceOver was not tested (no Mac available).

| Step | Expected announcement | NVDA result | VoiceOver result |
|---|---|---|---|
| Focus Deck A low knob | "Deck A low EQ, slider, 0 decibels" | ✅ "Deck A low EQ slider 0 decibels" (after "Deck A EQ and gain grouping") | Not tested |
| Arrow up | "plus 1 decibel" + live "Deck A low, plus 1 decibel" | ✅ "Deck A low, plus 1 decibel" · "plus 1 decibel" | Not tested |
| Focus crossfader | "Crossfader, slider, centre, both decks equal" | ✅ "Crossfader slider centre, both decks equal" | Not tested |
| Preview plan | "Plan ready: 4 changes…" | ✅ "Reading the vibe…" then "Plan ready: 2 changes. Shape the EQ." (prompt "make it warmer") | Not tested |
| Load broken file | "Deck B: We couldn't read this file…" (assertive) | ✅ "Loading broken-file.mp3…" · progress bar "Decoding off the main thread" · "Deck B: We couldn't read this file. Try WAV, MP3, FLAC, OGG or M4A." | Not tested |

Also heard on the way: landmarks (banner, navigation, main, Deck A region, Mixer region), every button name ("Play Deck A", "Cue Deck A", "Load a file into Deck A", "Eject Deck A"), the waveform as "Deck A position slider 0 seconds of 1 minute 15 seconds", and the spectrum as a graphic with a text alternative.

## Token contrast (computed)

| Theme | Foreground | Background | Ratio | Needed |
|---|---|---|---|---|
| dark | `--color-text-base` | `--color-bg-base` | 18.24 | 4.5 |
| dark | `--color-text-base` | `--color-bg-elevated` | 16.57 | 4.5 |
| dark | `--color-text-subdued` | `--color-bg-elevated` | 7.32 | 4.5 |
| dark | `--color-text-subdued` | `--color-bg-sunken` | 8.25 | 4.5 |
| dark | `--color-text-subdued` | `--color-bg-base` | 8.05 | 4.5 |
| dark | `--color-accent-text` | `--color-bg-elevated` | 10.31 | 4.5 |
| dark | `--color-on-accent` | `--color-accent` | 8.40 | 4.5 |
| dark | `--color-on-deck` | `--color-deck-a` | 8.52 | 4.5 |
| dark | `--color-on-deck` | `--color-deck-b` | 7.53 | 4.5 |
| dark | `--color-deck-a-text` | `--color-bg-sunken` | 11.61 | 4.5 |
| dark | `--color-deck-b-text` | `--color-bg-sunken` | 10.50 | 4.5 |
| dark | `--color-negative-text` | `--color-bg-sunken` | 8.95 | 4.5 |
| dark | `--color-negative-text` | `--color-bg-elevated` | 7.95 | 4.5 |
| dark | `--color-on-warning` | `--color-warning` | 9.55 | 4.5 |
| dark | `--color-knob-track` | `--color-bg-sunken` | 3.72 | 3 |
| dark | `--color-knob-track` | `--color-bg-elevated` | 3.30 | 3 |
| dark | `--color-focus` | `--color-bg-base` | 14.23 | 3 |
| dark | `--color-focus` | `--color-bg-elevated` | 12.93 | 3 |
| dark | `--color-focus` | `--color-bg-sunken` | 14.57 | 3 |
| dark | `--color-fader-edge` | `--color-bg-elevated` | 4.59 | 3 |
| dark | `--color-accent` | `--color-bg-sunken` | 8.85 | 3 |
| dark | `--color-deck-b` | `--color-bg-sunken` | 7.82 | 3 |
| light | `--color-text-base` | `--color-bg-base` | 17.74 | 4.5 |
| light | `--color-text-base` | `--color-bg-elevated` | 15.76 | 4.5 |
| light | `--color-text-subdued` | `--color-bg-elevated` | 7.07 | 4.5 |
| light | `--color-text-subdued` | `--color-bg-sunken` | 6.26 | 4.5 |
| light | `--color-text-subdued` | `--color-bg-base` | 7.96 | 4.5 |
| light | `--color-accent-text` | `--color-bg-elevated` | 6.01 | 4.5 |
| light | `--color-on-accent` | `--color-accent` | 5.04 | 4.5 |
| light | `--color-on-deck` | `--color-deck-a` | 5.04 | 4.5 |
| light | `--color-on-deck` | `--color-deck-b` | 6.52 | 4.5 |
| light | `--color-deck-a-text` | `--color-bg-sunken` | 5.32 | 4.5 |
| light | `--color-deck-b-text` | `--color-bg-sunken` | 6.03 | 4.5 |
| light | `--color-negative-text` | `--color-bg-sunken` | 5.61 | 4.5 |
| light | `--color-negative-text` | `--color-bg-elevated` | 6.34 | 4.5 |
| light | `--color-on-warning` | `--color-warning` | 4.99 | 4.5 |
| light | `--color-knob-track` | `--color-bg-sunken` | 3.44 | 3 |
| light | `--color-knob-track` | `--color-bg-elevated` | 3.89 | 3 |
| light | `--color-focus` | `--color-bg-base` | 7.21 | 3 |
| light | `--color-focus` | `--color-bg-elevated` | 6.41 | 3 |
| light | `--color-focus` | `--color-bg-sunken` | 5.67 | 3 |
| light | `--color-fader-edge` | `--color-bg-elevated` | 7.07 | 3 |
| light | `--color-accent` | `--color-bg-sunken` | 3.75 | 3 |
| light | `--color-deck-b` | `--color-bg-sunken` | 4.84 | 3 |
| contrast | `--color-text-base` | `--color-bg-base` | 21.00 | 4.5 |
| contrast | `--color-text-base` | `--color-bg-elevated` | 20.30 | 4.5 |
| contrast | `--color-text-subdued` | `--color-bg-elevated` | 15.06 | 4.5 |
| contrast | `--color-text-subdued` | `--color-bg-sunken` | 15.58 | 4.5 |
| contrast | `--color-text-subdued` | `--color-bg-base` | 15.58 | 4.5 |
| contrast | `--color-accent-text` | `--color-bg-elevated` | 16.01 | 4.5 |
| contrast | `--color-on-accent` | `--color-accent` | 14.71 | 4.5 |
| contrast | `--color-on-deck` | `--color-deck-a` | 14.71 | 4.5 |
| contrast | `--color-on-deck` | `--color-deck-b` | 11.28 | 4.5 |
| contrast | `--color-deck-a-text` | `--color-bg-sunken` | 16.56 | 4.5 |
| contrast | `--color-deck-b-text` | `--color-bg-sunken` | 13.88 | 4.5 |
| contrast | `--color-negative-text` | `--color-bg-sunken` | 10.85 | 4.5 |
| contrast | `--color-negative-text` | `--color-bg-elevated` | 10.49 | 4.5 |
| contrast | `--color-on-warning` | `--color-warning` | 15.52 | 4.5 |
| contrast | `--color-knob-track` | `--color-bg-sunken` | 8.46 | 3 |
| contrast | `--color-knob-track` | `--color-bg-elevated` | 8.18 | 3 |
| contrast | `--color-focus` | `--color-bg-base` | 16.56 | 3 |
| contrast | `--color-focus` | `--color-bg-elevated` | 16.01 | 3 |
| contrast | `--color-focus` | `--color-bg-sunken` | 16.56 | 3 |
| contrast | `--color-fader-edge` | `--color-bg-elevated` | 20.30 | 3 |
| contrast | `--color-accent` | `--color-bg-sunken` | 14.71 | 3 |
| contrast | `--color-deck-b` | `--color-bg-sunken` | 11.28 | 3 |

## Automated checks

- **axe DevTools** (axe-core 4.13, WCAG 2.1 AA) with both decks loaded: **0 issues** — 0 critical, 0 serious, 0 moderate, 0 minor. Evidence: `evidence/w4-axe.png` (the free version has no JSON export).
- **Lighthouse Accessibility: 100** (desktop, Incognito) — `evidence/w4-lighthouse.html`.
- **Themes:** dark, light and high-contrast with both decks playing — `evidence/w4-theme-dark.png`, `evidence/w4-theme-light.png`, `evidence/w4-theme-contrast.png`. Token contrast for each theme is in the table above.
- **Error messages** are shown inline on the affected deck and announced assertively — `evidence/w3-errors/`.
