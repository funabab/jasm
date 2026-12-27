import { errorName } from '../../shared/errors.ts';
import { isString } from '../../shared/guards.ts';
import type { Guard } from '../../shared/guards.ts';
import { packBlobs, unpackBlobs } from './blob-packing.ts';

const DATABASE_NAME = 'bloody-jasm';
const DATABASE_VERSION = 1;
const TABLES = ['jars', 'saves', 'states', 'games', 'kv'] as const;
export type Table = (typeof TABLES)[number];

const OPEN_TIMEOUT_MS = 5000;
const READ_TIMEOUT_MS = 15000;

type Operation<T> = (table: IDBObjectStore) => IDBRequest<T>;

let connection: Promise<IDBDatabase> | null = null;

function connect(): Promise<IDBDatabase> {
  return (connection ??= new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('The browser does not open its storage.')), OPEN_TIMEOUT_MS);
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    const forgetConnection = () => {
      connection = null;
    };
    request.onupgradeneeded = () => {
      for (const table of TABLES) request.result.createObjectStore(table);
    };
    request.onsuccess = () => {
      const database = request.result;
      clearTimeout(timeout);
      database.onclose = forgetConnection;
      database.onversionchange = () => {
        database.close();
        forgetConnection();
      };
      connection = Promise.resolve(database);
      resolve(database);
    };
    request.onerror = () => {
      clearTimeout(timeout);
      forgetConnection();
      reject(request.error);
    };
  }));
}

const openTransactions = new Set<IDBTransaction>();
let returnToPage: Promise<unknown> | null = null;

function abortUnlessEnded(transaction: IDBTransaction): void {
  try {
    transaction.abort();
  } catch (e) {
    if (errorName(e) !== 'InvalidStateError') throw e;
  }
}

globalThis.addEventListener?.('pagehide', () => {
  returnToPage = new Promise((resolve) => addEventListener('pageshow', resolve, { once: true }));
  for (const transaction of openTransactions) abortUnlessEnded(transaction);
});

async function runTransaction<T>(
  table: Table,
  mode: 'readonly' | 'readwrite',
  operation: Operation<T>,
  { commitsEarly = false }: { commitsEarly?: boolean } = {},
): Promise<T> {
  const database = await connect();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(table, mode);
    const request = operation(transaction.objectStore(table));
    const returnAtStart = returnToPage;
    let failure: Error | null = null;
    let readTimeout: ReturnType<typeof setTimeout> | undefined;
    openTransactions.add(transaction);
    if (mode === 'readonly')
      readTimeout = setTimeout(() => {
        failure = new Error('The browser does not read its storage.');
        abortUnlessEnded(transaction);
      }, READ_TIMEOUT_MS);
    const cleanUp = () => {
      clearTimeout(readTimeout);
      openTransactions.delete(transaction);
    };
    if (commitsEarly)
      request.onerror = () => {
        failure = request.error;
      };
    transaction.oncomplete = () => {
      cleanUp();
      if (failure) reject(failure);
      else resolve(request.result);
    };
    transaction.onabort = () => {
      cleanUp();
      const returned = returnToPage;
      const wasAbortedByLeaving = returned !== returnAtStart;
      if (returned && wasAbortedByLeaving)
        returned.then(() => runTransaction(table, mode, operation, { commitsEarly })).then(resolve, reject);
      else reject(failure ?? transaction.error);
    };
    if (commitsEarly) transaction.commit?.();
  });
}

const read = <T>(table: Table, operation: Operation<T>) => runTransaction(table, 'readonly', operation);

async function write<T>(table: Table, operation: Operation<T>): Promise<void> {
  await runTransaction(table, 'readwrite', operation, { commitsEarly: true });
}

export async function get<T>(table: Table, key: string, isExpected: Guard<T>): Promise<T | undefined> {
  const value = await getUnchecked(table, key);
  return isExpected(value) ? value : undefined;
}

export const getUnchecked = async (table: Table, key: string): Promise<unknown> =>
  unpackBlobs(await read<unknown>(table, (objects) => objects.get(key)));

let refusesBlobs = false;

export async function put(table: Table, key: string, value: unknown): Promise<void> {
  const accepted = refusesBlobs ? await packBlobs(value) : value;
  try {
    await write(table, (objects) => objects.put(accepted, key));
  } catch (e) {
    const packed = errorName(e) === 'QuotaExceededError' ? accepted : await packBlobs(accepted);
    if (packed === accepted) throw e;
    await write(table, (objects) => objects.put(packed, key));
    refusesBlobs = true;
  }
}

export async function update(table: Table, key: string, change: (previous: unknown) => unknown): Promise<void> {
  await runTransaction<unknown>(table, 'readwrite', (objects) => {
    const request: IDBRequest<unknown> = objects.get(key);
    request.onsuccess = () => {
      const changed = change(request.result);
      if (changed !== undefined) objects.put(changed, key);
    };
    return request;
  });
}

export const remove = (table: Table, key: string): Promise<void> => write(table, (objects) => objects.delete(key));

export const keys = async (table: Table): Promise<string[]> =>
  (await read(table, (objects) => objects.getAllKeys())).filter(isString);

export async function getByPrefix<T>(
  table: Table,
  prefix: string,
  isExpected: Guard<T>,
): Promise<[key: string, value: T][]> {
  const range = IDBKeyRange.bound(prefix, prefix + '\uffff');
  const [foundKeys, values] = await Promise.all([
    read(table, (objects) => objects.getAllKeys(range)),
    read<unknown[]>(table, (objects) => objects.getAll(range)),
  ]);
  return foundKeys.flatMap((key, i): [string, T][] => {
    const value = unpackBlobs(values[i]);
    return isString(key) && isExpected(value) ? [[key, value]] : [];
  });
}

export const requestPersistence = (): void => void navigator.storage?.persist?.().catch(() => {});
