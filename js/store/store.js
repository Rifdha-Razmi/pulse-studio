// @ts-check
import { createHistory } from './history.js';

/** Thrown when code tries to write to the store outside dispatch(). */
export class StoreWriteError extends Error {
  name = 'StoreWriteError';
}

/**
 * @typedef {import('./history.js').Patch} Patch
 * @typedef {{ type: string, [key: string]: any }} Action
 * @typedef {{ reduce: (draft: any, action: Action) => void, undoable?: boolean, label?: (action: Action) => string }} Handler
 */

/** @param {unknown} v */
const copy = (v) => (v && typeof v === 'object' ? structuredClone(v) : v);

/**
 * Reactive store built on Proxy.
 * - State changes only inside dispatch(); direct writes throw.
 * - Notifications are batched in a microtask (ten changes → one render).
 * - Undoable actions record patches into a command-pattern history.
 *
 * @param {object} initial
 * @param {{ handlers: Record<string, Handler>, historyLimit?: number, onAction?: (a: Action, p: Patch[]) => void }} options
 */
export function createStore(initial, { handlers, historyLimit = 100, onAction }) {
  const root = structuredClone(initial);
  /** @type {Map<string, Set<(value: any, changed: string[]) => void>>} */
  const listeners = new Map();
  /** @type {Set<(state: any) => void>} */
  const historyListeners = new Set();
  /** @type {WeakMap<object, any>} */
  const proxies = new WeakMap();
  let writable = false;
  /** @type {Patch[] | null} */
  let recorder = null;
  /** @type {Set<string>} */
  const pending = new Set();
  let scheduled = false;

  /** @param {string} path */
  function queueNotify(path) {
    pending.add(path);
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(flush);
  }

  function flush() {
    scheduled = false;
    const changed = [...pending];
    pending.clear();
    for (const [lpath, fns] of listeners) {
      const hit = lpath === '*' || changed.some(
        (c) => c === lpath || c.startsWith(lpath + '.') || lpath.startsWith(c + '.'),
      );
      if (!hit) continue;
      const value = lpath === '*' ? state : get(lpath);
      for (const fn of [...fns]) {
        try {
          fn(value, changed);
        } catch (err) {
          reportError(err);
        }
      }
    }
  }

  /**
   * @param {any} obj
   * @param {string[]} path
   */
  function wrap(obj, path) {
    const cached = proxies.get(obj);
    if (cached) return cached;
    const proxy = new Proxy(obj, {
      get(t, k) {
        const v = Reflect.get(t, k);
        if (typeof k === 'symbol') return v;
        return v && typeof v === 'object' ? wrap(v, [...path, k]) : v;
      },
      set(t, k, v) {
        if (!writable) throw new StoreWriteError(`Direct write to "${[...path, String(k)].join('.')}". Use dispatch().`);
        const prev = t[k];
        if (Object.is(prev, v)) return true;
        const value = copy(v);
        recorder?.push({ path: [...path, String(k)], value: copy(value), prev: copy(prev) });
        Reflect.set(t, k, value);
        queueNotify([...path, String(k)].join('.'));
        return true;
      },
      deleteProperty() {
        throw new StoreWriteError('Deleting store keys is not supported.');
      },
    });
    proxies.set(obj, proxy);
    return proxy;
  }

  const state = wrap(root, []);

  /** @param {string} path */
  function get(path) {
    let cur = state;
    for (const k of path.split('.')) {
      if (cur == null) return undefined;
      cur = cur[k];
    }
    return cur;
  }

  /** Apply patches without recording (used by undo/redo and restore). @param {Patch[]} patches */
  function applyPatches(patches) {
    writable = true;
    try {
      for (const p of patches) {
        let target = state;
        for (let i = 0; i < p.path.length - 1; i++) target = target[p.path[i]];
        target[p.path[p.path.length - 1]] = copy(p.value);
      }
    } finally {
      writable = false;
    }
  }

  const history = createHistory({
    limit: historyLimit,
    apply: applyPatches,
    onChange: () => historyListeners.forEach((fn) => fn(history)),
  });

  /** @param {Action} action @returns {Patch[]} */
  function dispatch(action) {
    const handler = handlers[action.type];
    if (!handler) throw new Error(`Unknown action type: ${action.type}`);
    /** @type {Patch[]} */
    const patches = [];
    writable = true;
    recorder = patches;
    try {
      handler.reduce(state, action);
    } finally {
      writable = false;
      recorder = null;
    }
    if (patches.length && handler.undoable && !action.skipHistory) {
      history.record(handler.label ? handler.label(action) : action.type, patches);
    }
    onAction?.(action, patches);
    return patches;
  }

  return {
    /** Read-only reactive view of the state. */
    state,
    dispatch,
    get,
    /**
     * Subscribe to a dot path ("decks.B.eq.high") or "*" for everything.
     * @param {string} path
     * @param {(value: any, changed: string[]) => void} fn
     * @returns {() => void} unsubscribe
     */
    subscribe(path, fn) {
      let set = listeners.get(path);
      if (!set) listeners.set(path, (set = new Set()));
      set.add(fn);
      return () => {
        set?.delete(fn);
        if (set && !set.size) listeners.delete(path);
      };
    },
    /** @param {(h: any) => void} fn */
    onHistory(fn) {
      historyListeners.add(fn);
      return () => historyListeners.delete(fn);
    },
    undo: () => history.undo(),
    redo: () => history.redo(),
    canUndo: () => history.canUndo(),
    canRedo: () => history.canRedo(),
    /** @param {string} label */
    beginTransaction: (label) => history.begin(label),
    commitTransaction: () => history.commit(),
    history,
    /** Plain (non-proxy) deep copy of a path, for saving. @param {string} [path] */
    snapshot(path) {
      const v = path ? get(path) : state;
      return v && typeof v === 'object' ? structuredClone(unwrap(path)) : v;
    },
  };

  /** @param {string | undefined} path */
  function unwrap(path) {
    let cur = root;
    if (path) for (const k of path.split('.')) cur = cur?.[k];
    return cur;
  }

  /** @param {unknown} err */
  function reportError(err) {
    queueMicrotask(() => {
      throw err;
    });
  }
}
