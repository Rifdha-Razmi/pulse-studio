import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validatePlan, describeAction } from '../js/ai/schema.js';
import { createInitialState } from '../js/store/actions.js';
import { PromptValidationError } from '../js/util/errors.js';

test('clamps EQ, BPM and duration to safe ranges', () => {
  const p = validatePlan({
    summary: 's',
    confidence: 2,
    actions: [
      { type: 'eq', deck: 'A', band: 'low', gainDb: 40 },
      { type: 'tempo', deck: 'B', bpm: 400 },
      { type: 'crossfade', to: 'B', durationSec: 0.01 },
    ],
  });
  assert.equal(p.actions[0].gainDb, 12);
  assert.equal(p.actions[1].bpm, 180);
  assert.equal(p.actions[2].durationSec, 0.5);
  assert.equal(p.confidence, 1);
});

test('drops unknown action types and bad fields', () => {
  const p = validatePlan({
    summary: 's',
    confidence: 0.5,
    actions: [{ type: 'reverb', amount: 1 }, { type: 'eq', deck: 'C', band: 'low', gainDb: 1 }, { type: 'eq', deck: 'A', band: 'air', gainDb: 1 }, null],
  });
  assert.equal(p.actions.length, 0);
});

test('throws PromptValidationError on wrong shape', () => {
  assert.throws(() => validatePlan('nope'), PromptValidationError);
  assert.throws(() => validatePlan({ summary: 'x' }), PromptValidationError);
  assert.throws(() => validatePlan([]), PromptValidationError);
});

test('later actions on the same target replace earlier ones', () => {
  const p = validatePlan({ summary: 's', confidence: 1, actions: [
    { type: 'eq', deck: 'A', band: 'low', gainDb: 1 },
    { type: 'eq', deck: 'A', band: 'low', gainDb: 4 },
  ] });
  assert.deepEqual(p.actions, [{ type: 'eq', deck: 'A', band: 'low', gainDb: 4 }]);
});

test('tempo on a deck without BPM is dropped with a note', () => {
  const p = validatePlan({ summary: 's', confidence: 1, actions: [{ type: 'tempo', deck: 'A', bpm: 90 }] }, createInitialState());
  assert.equal(p.actions.length, 0);
  assert.equal(p.notes.length, 1);
});

test('keeps clarifying suggestions', () => {
  const p = validatePlan({ summary: '', confidence: 0, actions: [], suggestions: ['Warmer', 'Brighter', 5] });
  assert.deepEqual(p.suggestions, ['Warmer', 'Brighter']);
});

test('describes actions in plain language', () => {
  const s = createInitialState();
  assert.equal(describeAction({ type: 'eq', deck: 'B', band: 'high', gainDb: -6 }, s), 'Deck B Treble (high): 0 dB → −6 dB');
  assert.equal(describeAction({ type: 'crossfade', to: 'B', durationSec: 8 }, s), 'Crossfade to Deck B over 8 s');
});
