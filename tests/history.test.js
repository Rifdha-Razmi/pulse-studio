import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compressPatches, invertPatches, createHistory } from '../js/store/history.js';

test('compress keeps first prev and last value per path', () => {
  const out = compressPatches([
    { path: ['a'], prev: 0, value: 1 },
    { path: ['a'], prev: 1, value: 2 },
    { path: ['b'], prev: 5, value: 6 },
  ]);
  assert.deepEqual(out, [{ path: ['a'], prev: 0, value: 2 }, { path: ['b'], prev: 5, value: 6 }]);
});

test('compress drops no-op patches', () => {
  assert.deepEqual(compressPatches([{ path: ['a'], prev: 1, value: 2 }, { path: ['a'], prev: 2, value: 1 }]), []);
});

test('invert reverses order and swaps values', () => {
  const inv = invertPatches([{ path: ['a'], prev: 0, value: 1 }, { path: ['b'], prev: 2, value: 3 }]);
  assert.deepEqual(inv, [{ path: ['b'], value: 2, prev: 3 }, { path: ['a'], value: 0, prev: 1 }]);
});

test('undo applies inverse patches; redo applies patches', () => {
  const applied = [];
  const h = createHistory({ apply: (p) => applied.push(p) });
  h.record('x', [{ path: ['a'], prev: 0, value: 1 }]);
  h.undo();
  h.redo();
  assert.deepEqual(applied, [[{ path: ['a'], value: 0, prev: 1 }], [{ path: ['a'], prev: 0, value: 1 }]]);
});

test('empty transactions create no entry', () => {
  const h = createHistory({ apply: () => {} });
  h.begin('drag');
  h.commit();
  assert.equal(h.size, 0);
});

test('summary lists newest first', () => {
  const h = createHistory({ apply: () => {} });
  h.record('one', [{ path: ['a'], prev: 0, value: 1 }]);
  h.record('two', [{ path: ['a'], prev: 1, value: 2 }]);
  assert.deepEqual(h.summary(), { count: 2, recent: ['two', 'one'] });
});
