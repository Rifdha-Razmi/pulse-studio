# Week 1 update — Rifdha Zainab

## Shipped this week
- RFC draft and ADR-001 (store design: Proxy + patch-based undo).
- Semantic HTML shell: landmarks, "Skip to mixer" link, native `<dialog>` for presets, sessions, shortcuts, settings and delete confirmation.
- Token layer in oklch with dark, light and high-contrast themes inside `@layer reset, tokens, base, layout, components, utilities, overrides`.
- Proxy store with `dispatch`, path subscriptions, microtask-batched notifications, undo/redo with inverse patches (cap 100) and drag transactions.
- `<eq-knob>` and `<x-fader>` with `role="slider"`, arrow / Shift+arrow / Home / End, double-click or Enter to reset, ElementInternals.
- PR #1 `feat(FR-10)`, tag v0.1

## Exit criteria status
- [x] Undo/redo works on knob changes — evidence: `tests/store.test.js`, `tests/history.test.js`
- [x] Shell is keyboard-navigable in every theme
- [ ] RFC approved by mentor — open questions listed in `docs/RFC.md`
- [x] Shell passes axe with 0 serious issues — evidence: `evidence/w4-axe.png` (0 issues)

## Numbers
INP p75: — | CLS: — | FPS avg: — | JS gz: — (no audio yet)

## Decisions made
- [ADR-001](../ADR-001.md)

## Risks and blockers
- On-device model availability depends on the laptop GPU; fallback parser is built first.

## Plan for next week
- Audio graph, file loading through a Worker, waveform and spectrum, AudioWorklet meter.
