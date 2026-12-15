# Week 2 update — Rifdha Zainab

## Shipped this week
- FR-01: drag-and-drop / file picker; decode, peaks and BPM in `decode.worker.js`; files written to OPFS by content hash.
- FR-02: play, pause, cue and seek per deck (click or arrow keys on the waveform).
- FR-03: equal-power crossfader with ≥ 10 ms ramps.
- FR-04 / FR-05: 3-band EQ (250 Hz low shelf, 1 kHz peak, 4 kHz high shelf, ±12 dB), per-deck gain, master volume, DynamicsCompressor limiter, AudioWorklet peak meter with CLIP warning above −1 dBFS.
- FR-06 / FR-07: spectrum (FFT 2048, 64 log bars) and scrolling waveform drawn with OffscreenCanvas in a Worker; reduced-motion mode.
- ADR-002 (threading decisions).
- PR #2 `feat(FR-01)` and PR #3 `feat(FR-03)`, tag v0.2

## Exit criteria status
- [x] Two tracks mix without clicks
- [x] Visualiser 58+ fps over 60 s — evidence: `evidence/w2-fps-log.csv`
- [x] Corrupted file shows an error on that deck only — evidence: `evidence/w3-errors/broken-file.png`
- [x] No long tasks during playback — evidence: `evidence/w2-main-thread.png` (0 tasks over 50 ms)

## Numbers
INP p75: 64 ms | CLS: 0.000 | FPS avg: 60.0 | JS gz: ≈ 67 KB

## Decisions made
- [ADR-002](../ADR-002.md)

## Risks and blockers
- BPM above ~160 can be read at half tempo (documented in README known limits).

## Plan for next week
- Vibe prompts (AI + fallback), plan preview, persistence, voice and BPM Sync.
