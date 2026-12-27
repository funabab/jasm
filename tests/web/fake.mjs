// Stand-ins for what Node has not and the modules under web/js/ use.

/** localStorage or sessionStorage; `refuses` throws as a browser does that keeps nothing. */
export function storage(had = {}, refuses = false) {
  const all = new Map(Object.entries(had));
  const no = () => {
    if (refuses) throw new DOMException('refused', 'SecurityError');
  };
  return {
    all,
    getItem: (k) => {
      no();
      return all.get(k) ?? null;
    },
    setItem: (k, v) => {
      no();
      all.set(k, String(v));
    },
    removeItem: (k) => {
      no();
      all.delete(k);
    },
  };
}
/**
 * As much of IndexedDB as web/js/store.js uses. `late(table, key)` answers how many milliseconds a
 * read takes, so that a test can have two come back in the wrong order.
 */
export function database(late = () => 0) {
  const tables = new Map();
  const clone = (v) => (v === undefined ? v : structuredClone(v));
  const db = {
    createObjectStore: (t) => tables.set(t, new Map()),
    transaction(name) {
      const t = tables.get(name);
      const tx = {
        left: 0,
        commit() {},
        abort() {
          tx.onabort?.();
        },
      };
      const ask = (value, ms = 0) => {
        const r = { result: undefined };
        tx.left++;
        setTimeout(() => {
          r.result = value();
          r.onsuccess?.();
          if (!--tx.left) setTimeout(() => tx.oncomplete?.(), 0);
        }, ms);
        return r;
      };
      const within = (range) => [...t.keys()].sort().filter((k) => !range || (k >= range.low && k <= range.high));
      tx.objectStore = () => ({
        get: (k) => ask(() => clone(t.get(k)), late(name, k)),
        put: (v, k) =>
          ask(() => {
            t.set(k, clone(v));
          }),
        delete: (k) =>
          ask(() => {
            t.delete(k);
          }),
        getAllKeys: (range) => ask(() => within(range)),
        getAll: (range) => ask(() => within(range).map((k) => clone(t.get(k)))),
      });
      return tx;
    },
  };
  globalThis.IDBKeyRange = { bound: (low, high) => ({ low, high }) };
  globalThis.indexedDB = {
    open() {
      const r = { result: db };
      setTimeout(() => {
        r.onupgradeneeded();
        r.onsuccess();
      }, 0);
      return r;
    },
  };
  return tables;
}
