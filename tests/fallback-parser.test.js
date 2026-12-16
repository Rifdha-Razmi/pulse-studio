import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fallbackParser } from '../js/ai/fallback-parser.js';
import { createInitialState } from '../js/store/actions.js';

/** Deck A playing at 120 BPM and dominant; Deck B loaded at 100 BPM. */
function state() {
  const s = createInitialState();
  s.mixer.crossfader = 20;
  Object.assign(s.decks.A, { status: 'ready', bpm: 120, playing: true, track: { name: 'a.wav' } });
  Object.assign(s.decks.B, { status: 'ready', bpm: 100, track: { name: 'b.wav' } });
  return s;
}
const find = (plan, pred) => plan.actions.find(pred);
const eq = (plan, deck, band) => find(plan, (a) => a.type === 'eq' && a.deck === deck && a.band === band)?.gainDb;

test('1. Smoothly transition to a lo-fi rainy night EQ at 90 BPM', () => {
  const p = fallbackParser('Smoothly transition to a lo-fi rainy night EQ at 90 BPM', state());
  const xf = find(p, (a) => a.type === 'crossfade');
  assert.equal(xf.to, 'B');
  assert.ok(xf.durationSec >= 8 && xf.durationSec <= 12);
  assert.equal(eq(p, 'B', 'high'), -6);
  assert.equal(eq(p, 'B', 'low'), 3);
  assert.deepEqual(find(p, (a) => a.type === 'tempo'), { type: 'tempo', deck: 'B', bpm: 90 });
});

test('2. Make it warmer', () => {
  const p = fallbackParser('Make it warmer', state());
  assert.ok(eq(p, 'A', 'high') <= -3 && eq(p, 'A', 'high') >= -4);
  assert.equal(eq(p, 'A', 'low'), 2);
});

test('3. More bass on deck B', () => {
  const p = fallbackParser('More bass on deck B', state());
  const v = eq(p, 'B', 'low');
  assert.ok(v >= 4 && v <= 6);
  assert.equal(p.actions.length, 1);
});

test('4. Cut the highs on A', () => {
  const p = fallbackParser('Cut the highs on A', state());
  assert.ok(eq(p, 'A', 'high') <= -6);
});

test('5. Switch to the other track quickly', () => {
  const p = fallbackParser('Switch to the other track quickly', state());
  assert.deepEqual(p.actions, [{ type: 'crossfade', to: 'B', durationSec: 2 }]);
});

test('6. Slow it down to 85', () => {
  const p = fallbackParser('Slow it down to 85', state());
  assert.deepEqual(p.actions, [{ type: 'tempo', deck: 'A', bpm: 85 }]);
});

test('7. Match the tempos', () => {
  const p = fallbackParser('Match the tempos', state());
  assert.deepEqual(p.actions, [{ type: 'tempo', deck: 'B', bpm: 120 }]);
});

test('8. Reset the EQ', () => {
  const s = state();
  s.decks.A.eq.high = -6;
  const p = fallbackParser('Reset the EQ', s);
  assert.equal(p.actions.length, 6);
  assert.ok(p.actions.every((a) => a.type === 'eq' && a.gainDb === 0));
});

test('9. Brighter and more energetic', () => {
  const p = fallbackParser('Brighter and more energetic', state());
  const h = eq(p, 'A', 'high');
  assert.ok(h >= 3 && h <= 4);
  assert.equal(eq(p, 'A', 'mid'), 1);
});

test('10. Blend both tracks evenly', () => {
  const p = fallbackParser('Blend both tracks evenly', state());
  assert.equal(p.actions.length, 1);
  assert.equal(p.actions[0].type, 'crossfade');
  assert.equal(p.actions[0].to, 'center');
});

test('11. Make it sound like late-night radio', () => {
  const p = fallbackParser('Make it sound like late-night radio', state());
  assert.equal(eq(p, 'A', 'low'), -2);
  assert.equal(eq(p, 'A', 'mid'), 2);
  assert.equal(eq(p, 'A', 'high'), -4);
});

test('12. Make it better → clarifying chips, no actions', () => {
  const p = fallbackParser('Make it better', state());
  assert.equal(p.actions.length, 0);
  assert.deepEqual(p.suggestions, ['Warmer', 'Brighter', 'Slower', 'More bass']);
});

test('clarify chips each produce a plan', () => {
  for (const chip of ['Warmer', 'Brighter', 'Slower', 'More bass']) {
    const p = fallbackParser(chip, state());
    assert.ok(p.actions.length > 0, chip);
  }
});

test('tempo is skipped with a note when BPM is unknown', () => {
  const s = state();
  s.decks.B.bpm = null;
  const p = fallbackParser('Smoothly transition to a lo-fi rainy night EQ at 90 BPM', s);
  assert.ok(!p.actions.some((a) => a.type === 'tempo'));
  assert.ok(p.notes?.length);
});

test('"put on a rainy vibe" does not target deck A by name', () => {
  const s = state();
  s.mixer.crossfader = 80; // B active
  const p = fallbackParser('put on a rainy vibe', s);
  assert.ok(p.actions.every((a) => a.deck === 'B'));
});

test('explicit duration in seconds and beats', () => {
  assert.equal(fallbackParser('fade to deck B over 16 seconds', state()).actions[0].durationSec, 16);
  assert.equal(fallbackParser('blend into B over 8 beats', state()).actions[0].durationSec, 4);
});
