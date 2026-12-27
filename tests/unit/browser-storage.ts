import { must } from '../../tools/lib/args.ts';

interface FakeRequest {
  result: unknown;
  onsuccess?: () => void;
}
interface KeyRange {
  low: string;
  high: string;
}
interface FakeStore {
  get(key: string): FakeRequest;
  put(value: unknown, key: string): FakeRequest;
  delete(key: string): FakeRequest;
  getAllKeys(range?: KeyRange): FakeRequest;
  getAll(range?: KeyRange): FakeRequest;
}
interface FakeTransaction {
  pendingRequests: number;
  commit(): void;
  abort(): void;
  onabort?: () => void;
  oncomplete?: () => void;
  objectStore?: () => FakeStore;
}
type ReadDelay = (table: string, key: string) => number;

export function fakeWebStorage(
  initial: Record<string, string> = {},
  refusesAccess = false,
): Storage & { all: Map<string, string> } {
  const all = new Map(Object.entries(initial));
  const checkAccess = () => {
    if (refusesAccess) throw new DOMException('refused', 'SecurityError');
  };
  return {
    all,
    get length() {
      return all.size;
    },
    key: (index) => [...all.keys()][index] ?? null,
    clear: () => all.clear(),
    getItem: (key) => {
      checkAccess();
      return all.get(key) ?? null;
    },
    setItem: (key, value) => {
      checkAccess();
      all.set(key, String(value));
    },
    removeItem: (key) => {
      checkAccess();
      all.delete(key);
    },
  };
}

const clone = (value: unknown) => (value === undefined ? value : structuredClone(value));

function fakeTransaction(tableName: string, table: Map<string, unknown>, readDelayMs: ReadDelay): FakeTransaction {
  const transaction: FakeTransaction = {
    pendingRequests: 0,
    commit() {},
    abort() {
      transaction.onabort?.();
    },
  };
  const request = (compute: () => unknown, delayMs = 0) => {
    const pending: FakeRequest = { result: undefined };
    transaction.pendingRequests++;
    setTimeout(() => {
      pending.result = compute();
      pending.onsuccess?.();
      if (!--transaction.pendingRequests) setTimeout(() => transaction.oncomplete?.(), 0);
    }, delayMs);
    return pending;
  };
  const keysIn = (range?: KeyRange) =>
    [...table.keys()].sort().filter((key) => !range || (key >= range.low && key <= range.high));
  transaction.objectStore = () => ({
    get: (key) => request(() => clone(table.get(key)), readDelayMs(tableName, key)),
    put: (value, key) =>
      request(() => {
        table.set(key, clone(value));
      }),
    delete: (key) =>
      request(() => {
        table.delete(key);
      }),
    getAllKeys: (range) => request(() => keysIn(range)),
    getAll: (range) => request(() => keysIn(range).map((key) => clone(table.get(key)))),
  });
  return transaction;
}

export function installFakeIndexedDb(readDelayMs: ReadDelay = () => 0): Map<string, Map<string, unknown>> {
  const tables = new Map<string, Map<string, unknown>>();
  const database = {
    createObjectStore: (name: string) => tables.set(name, new Map()),
    transaction: (name: string) => fakeTransaction(name, must(tables.get(name), `the table ${name}`), readDelayMs),
  };
  Object.assign(globalThis, {
    IDBKeyRange: { bound: (low: string, high: string): KeyRange => ({ low, high }) },
    indexedDB: {
      open() {
        const opening: { result: typeof database; onupgradeneeded?: () => void; onsuccess?: () => void } = {
          result: database,
        };
        setTimeout(() => {
          opening.onupgradeneeded?.();
          opening.onsuccess?.();
        }, 0);
        return opening;
      },
    },
  });
  return tables;
}
