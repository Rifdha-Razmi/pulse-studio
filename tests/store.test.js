import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore, StoreWriteError } from '../js/store/store.js';
import { handlers, createInitialState } from '../js/store/actions.js';

const make = () => createStore(createInitialState(), { handlers });
const tick = () => new Promise((r) => queueMicrotask(r));

test('dispatch changes state', () => {
  const s = make();
  s.dispatch({ type: 'SET_EQ', deck: 'B', band: 'high', gainDb: 1 });
  assert.equal(s.state.decks.B.eq.high, 1);
});

test('direct writes throw', () => {
  const s = make();
  assert.throws(() => {
    s.state.decks.A.eq.low = 3;
  }, StoreWriteError);
});

test('values are clamped to safe ranges', () => {
  const s = make();
  s.dispatch({ type: 'SET_EQ', deck: 'A', band: 'low', gainDb: 40 });
  s.dispatch({ type: 'SET_CROSSFADER', value: -5 });
  assert.equal(s.state.decks.A.eq.low, 12);
  assert.equal(s.state.mixer.crossfader, 0);
});

test('subscribers are batched into one microtask notification', async () => {
  const s = make();
  let calls = 0;
  s.subscribe('decks.A', () => calls++);
  for (let i = 0; i < 10; i++) s.dispatch({ type: 'SET_EQ', deck: 'A', band: 'low', gainDb: i });
  await tick();
  assert.equal(calls, 1);
});

test('path subscriptions only fire for related paths', async () => {
  const s = make();
  let a = 0, b = 0;
  s.subscribe('decks.A.eq.low', () => a++);
  s.subscribe('decks.B.eq.low', () => b++);
  s.dispatch({ type: 'SET_EQ', deck: 'A', band: 'low', gainDb: 2 });
  await tick();
  assert.equal(a, 1);
  assert.equal(b, 0);
});

test('subscriber receives the new value', async () => {
  const s = make();
  let got;
  s.subscribe('mixer.master', (v) => (got = v));
  s.dispatch({ type: 'SET_MASTER', value: 42 });
  await tick();
  assert.equal(got, 42);
});

test('unsubscribe stops notifications', async () => {
  const s = make();
  let n = 0;
  const off = s.subscribe('mixer', () => n++);
  off();
  s.dispatch({ type: 'SET_MASTER', value: 10 });
  await tick();
  assert.equal(n, 0);
});

test('undo/redo a single change', () => {
  const s = make();
  s.dispatch({ type: 'SET_EQ', deck: 'B', band: 'high', gainDb: -6 });
  s.undo();
  assert.equal(s.state.decks.B.eq.high, 0);
  s.redo();
  assert.equal(s.state.decks.B.eq.high, -6);
});

test('non-undoable actions are not recorded', () => {
  const s = make();
  s.dispatch({ type: 'DECK_PLAYING', deck: 'A', playing: true });
  assert.equal(s.canUndo(), false);
});

test('a drag transaction collapses into one history step', () => {
  const s = make();
  s.beginTransaction('Crossfader');
  for (let v = 50; v <= 90; v += 5) s.dispatch({ type: 'SET_CROSSFADER', value: v });
  s.commitTransaction();
  assert.equal(s.history.size, 1);
  s.undo();
  assert.equal(s.state.mixer.crossfader, 50);
});

test('an AI plan is one undo step', () => {
  const s = make();
  s.dispatch({ type: 'DECK_READY', deck: 'B', track: { name: 'b' }, bpm: 100 });
  const plan = {
    summary: 'x',
    confidence: 1,
    actions: [
      { type: 'eq', deck: 'B', band: 'high', gainDb: -6 },
      { type: 'eq', deck: 'B', band: 'low', gainDb: 3 },
      { type: 'tempo', deck: 'B', bpm: 90 },
      { type: 'crossfade', to: 'B', durationSec: 8 },
    ],
  };
  s.dispatch({ type: 'APPLY_PLAN', plan, now: 1000 });
  assert.equal(s.history.size, 1);
  assert.equal(s.state.decks.B.rate, 0.9);
  assert.equal(s.state.mixer.crossfader, 100);
  s.undo();
  assert.equal(s.state.decks.B.eq.high, 0);
  assert.equal(s.state.decks.B.eq.low, 0);
  assert.equal(s.state.decks.B.rate, 1);
  assert.equal(s.state.mixer.crossfader, 50);
  assert.equal(s.state.mixer.transition, null);
});

test('new action after undo clears the redo stack', () => {
  const s = make();
  s.dispatch({ type: 'SET_MASTER', value: 10 });
  s.undo();
  s.dispatch({ type: 'SET_MASTER', value: 20 });
  assert.equal(s.canRedo(), false);
});

test('history keeps at least 50 and caps at 100 entries', () => {
  const s = make();
  for (let i = 0; i < 130; i++) s.dispatch({ type: 'SET_MASTER', value: i % 2 ? 10 : 90 });
  assert.equal(s.history.size, 100);
  let n = 0;
  while (s.undo()) n++;
  assert.equal(n, 100);
});

test('snapshot returns a plain deep copy', () => {
  const s = make();
  const snap = s.snapshot('decks.A');
  snap.eq.low = 9;
  assert.equal(s.state.decks.A.eq.low, 0);
  assert.doesNotThrow(() => structuredClone(snap));
});

test('sync tempo matches Deck B to Deck A', () => {
  const s = make();
  s.dispatch({ type: 'DECK_READY', deck: 'A', track: { name: 'a' }, bpm: 120 });
  s.dispatch({ type: 'DECK_READY', deck: 'B', track: { name: 'b' }, bpm: 100 });
  s.dispatch({ type: 'SYNC_TEMPO' });
  assert.equal(s.state.decks.B.rate, 1.2);
  assert.equal(s.history.size, 1);
});
