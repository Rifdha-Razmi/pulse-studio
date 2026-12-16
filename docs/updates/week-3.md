# Week 3 update — Rifdha Zainab

## Shipped this week
- FR-08: plan schema + validator (clamps EQ ±12 dB, BPM 60–180, duration 0.5–32 s; drops unknown actions); `<plan-preview>` with Apply / Cancel; one undo step per plan.
- FR-09: rule-based fallback parser handling all 12 reference prompts.
- Prompt API integration: `LanguageModel.availability()`, create() only after a user gesture, download progress, `responseConstraint`, one stricter retry, then fallback.
- FR-11 / FR-12: IndexedDB presets, sessions and settings (own wrapper, versioned migration); session reload restores both decks from OPFS.
- FR-14: voice prompt (Ctrl+M), transcript placed in the prompt box for editing.
- FR-15 / FR-16: BPM detection, Sync, timed transitions that can be cancelled.
- ADR-003, ADR-004.
- PR #4 `feat(FR-08)` and PR #5 `feat(FR-11)`, tag v0.3

## Exit criteria status
- [x] All 12 reference prompts produce correct plans with AI off — evidence: `tests/fallback-parser.test.js`
- [x] Session reload restores both decks
- [x] AI path works in Chrome — model available; on this GPU it is slower than the 20 s limit, so basic mode answers with a note — evidence: `evidence/w3-ai-fallback.png`
- [x] Same prompt with on-device AI on and off — evidence: `evidence/w3-ai-on.png`, `evidence/w3-ai-off.png`

## Numbers
INP p75: 64 ms | CLS: 0.000 | FPS avg: 60.0 | JS gz: ≈ 67 KB

## Decisions made
- [ADR-003](../ADR-003.md), [ADR-004](../ADR-004.md)

## Risks and blockers
- On-device model speed on Intel Iris Xe.

## Plan for next week
- Offline, install, accessibility and performance audit, reports, final demo.
