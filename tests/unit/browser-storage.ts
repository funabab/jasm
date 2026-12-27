// Stand-ins for what Node has not and the modules under web/js/ use.
import { must } from '../../tools/lib/args.ts';

/** localStorage or sessionStorage; `refuses` throws as a browser does that keeps nothing. */
export function storage(had: Record<string, string> = {}, refuses = false): Storage & { all: Map<string, string> } {
  const all = new Map(Object.entries(had));
  const no = () => {
    if (refuses) throw new DOMException('refused', 'SecurityError');
  };
  return {
    all,
    get length() {
      return all.size;
    },
    key: (n) => [...all.keys()][n] ?? null,
    clear: () => all.clear(),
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
/** What store.ts asked for; it hangs up `onsuccess` and the like itself. */
interface Asked {
  result: unknown;
  onsuccess?: () => void;
}
interface Range {
  low: string;
  high: string;
}
interface Transaction {
  /** How many answers are still to come. */
  left: number;
  commit(): void;
  abort(): void;
  onabort?: () => void;
  oncomplete?: () => void;
  objectStore?: () => {
    get(k: string): Asked;
    put(v: unknown, k: string): Asked;
    delete(k: string): Asked;
    getAllKeys(range?: Range): Asked;
    getAll(range?: Range): Asked;
  };
}
/**
 * As much of IndexedDB as web/src/emulator/storage/database.ts uses. `late(table, key)` answers how many milliseconds a
 * read takes, so that a test can have two come back in the wrong order.
 */
export function database(late: (table: string, key: string) => number = () => 0): Map<string, Map<string, unknown>> {
  const tables = new Map<string, Map<string, unknown>>();
  const clone = (v: unknown) => (v === undefined ? v : structuredClone(v));
  const db = {
    createObjectStore: (t: string) => tables.set(t, new Map()),
    transaction(name: string) {
      const t = must(tables.get(name), `the table ${name}`);
      const tx: Transaction = {
        left: 0,
        commit() {},
        abort() {
          tx.onabort?.();
        },
      };
      const ask = (value: () => unknown, ms = 0) => {
        const r: Asked = { result: undefined };
        tx.left++;
        setTimeout(() => {
          r.result = value();
          r.onsuccess?.();
          if (!--tx.left) setTimeout(() => tx.oncomplete?.(), 0);
        }, ms);
        return r;
      };
      const within = (range?: Range) =>
        [...t.keys()].sort().filter((k) => !range || (k >= range.low && k <= range.high));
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
  Object.assign(globalThis, {
    IDBKeyRange: { bound: (low: string, high: string): Range => ({ low, high }) },
    indexedDB: {
      open() {
        const r: { result: typeof db; onupgradeneeded?: () => void; onsuccess?: () => void } = { result: db };
        setTimeout(() => {
          r.onupgradeneeded?.();
          r.onsuccess?.();
        }, 0);
        return r;
      },
    },
  });
  return tables;
}
