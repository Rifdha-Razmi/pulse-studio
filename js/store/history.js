// @ts-check
/**
 * Patch-based undo/redo history (command pattern).
 * Each entry stores { label, patches, inversePatches }. No full-state snapshots.
 * @typedef {{ path: string[], value: unknown, prev: unknown }} Patch
 * @typedef {{ label: string, patches: Patch[], inversePatches: Patch[] }} HistoryEntry
 */

/**
 * Collapse several patches to the same path into one (first prev, last value)
 * and drop patches that end where they started.
 * @param {Patch[]} patches
 * @returns {Patch[]}
 */
export function compressPatches(patches) {
  /** @type {Map<string, Patch>} */
  const byPath = new Map();
  for (const p of patches) {
    const key = p.path.join('.');
    const existing = byPath.get(key);
    if (existing) {
      existing.value = p.value;
      // keep insertion order stable: move to end so later writes apply last
      byPath.delete(key);
      byPath.set(key, existing);
    } else {
      byPath.set(key, { path: p.path, value: p.value, prev: p.prev });
    }
  }
  const out = [];
  for (const p of byPath.values()) {
    if (isSame(p.prev, p.value)) continue;
    out.push(p);
  }
  return out;
}

/** @param {unknown} a @param {unknown} b */
function isSame(a, b) {
  if (Object.is(a, b)) return true;
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    return JSON.stringify(a) === JSON.stringify(b);
  }
  return false;
}

/**
 * @param {Patch[]} patches
 * @returns {Patch[]}
 */
export function invertPatches(patches) {
  const out = [];
  for (let i = patches.length - 1; i >= 0; i--) {
    const p = patches[i];
    out.push({ path: p.path, value: p.prev, prev: p.value });
  }
  return out;
}

/**
 * @param {{ limit?: number, apply: (patches: Patch[]) => void, onChange?: () => void }} options
 */
export function createHistory({ limit = 100, apply, onChange = () => {} }) {
  /** @type {HistoryEntry[]} */
  const past = [];
  /** @type {HistoryEntry[]} */
  const future = [];
  /** @type {{ label: string, patches: Patch[] } | null} */
  let txn = null;

  /**
   * @param {string} label
   * @param {Patch[]} patches
   */
  function push(label, patches) {
    const compressed = compressPatches(patches);
    if (!compressed.length) return;
    past.push({ label, patches: compressed, inversePatches: invertPatches(compressed) });
    if (past.length > limit) past.shift();
    future.length = 0;
    onChange();
  }

  return {
    /**
     * Record patches. While a transaction is open they are merged into it.
     * @param {string} label
     * @param {Patch[]} patches
     */
    record(label, patches) {
      if (txn) {
        txn.patches.push(...patches);
        return;
      }
      push(label, patches);
    },
    /** Open a transaction (e.g. on pointerdown of a slider drag). @param {string} label */
    begin(label) {
      if (txn) this.commit();
      txn = { label, patches: [] };
    },
    /** Close the transaction and push it as ONE history entry. */
    commit() {
      if (!txn) return;
      const t = txn;
      txn = null;
      push(t.label, t.patches);
    },
    get inTransaction() {
      return txn !== null;
    },
    /** @returns {HistoryEntry | null} */
    undo() {
      if (txn) this.commit();
      const entry = past.pop();
      if (!entry) return null;
      apply(entry.inversePatches);
      future.push(entry);
      onChange();
      return entry;
    },
    /** @returns {HistoryEntry | null} */
    redo() {
      const entry = future.pop();
      if (!entry) return null;
      apply(entry.patches);
      past.push(entry);
      onChange();
      return entry;
    },
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
    /** Labels of the most recent entries, newest first. @param {number} n */
    summary(n = 10) {
      return { count: past.length, recent: past.slice(-n).reverse().map((e) => e.label) };
    },
    clear() {
      past.length = 0;
      future.length = 0;
      txn = null;
      onChange();
    },
    get size() {
      return past.length;
    },
  };
}
