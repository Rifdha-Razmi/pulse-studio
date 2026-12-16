import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimateBpm } from '../js/audio/bpm.js';

/** Synthetic steady 4/4: low kick on every beat, noise hat on off-beats. */
function clickTrack(bpm, seconds = 40, sr = 22050) {
  const out = new Float32Array(seconds * sr);
  const beat = 60 / bpm;
  let seed = 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let b = 0; b * beat < seconds; b++) {
    const s = Math.floor(b * beat * sr);
    for (let i = 0; i < sr * 0.25 && s + i < out.length; i++) {
      const t = i / sr;
      out[s + i] += Math.sin(2 * Math.PI * (55 + 80 * Math.exp(-t * 30)) * t) * Math.exp(-t * 8) * 0.8;
    }
    const h = Math.floor((b + 0.5) * beat * sr);
    for (let i = 0; i < sr * 0.05 && h + i < out.length; i++) out[h + i] += rnd() * Math.exp(-(i / sr) * 60) * 0.2;
  }
  return out;
}

for (const bpm of [90, 100, 120, 124, 128, 140]) {
  test(`detects ${bpm} BPM within ±2`, () => {
    const got = estimateBpm(clickTrack(bpm), 22050);
    assert.ok(got !== null && Math.abs(got - bpm) <= 2, `expected ${bpm}, got ${got}`);
  });
}

test('silence has no tempo', () => {
  assert.equal(estimateBpm(new Float32Array(22050 * 20), 22050), null);
});
