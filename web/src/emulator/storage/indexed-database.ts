import { errorName } from '../../shared/errors.ts';
import { isString } from '../../shared/guards.ts';
import type { Guard } from '../../shared/guards.ts';
import { packBlobs, unpackBlobs } from './blob-packing.ts';

const DATABASE_VERSION = 1;
const OPEN_TIMEOUT_MS = 5000;
const READ_TIMEOUT_MS = 15000;

type Operation<T> = (table: IDBObjectStore) => IDBRequest<T>;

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

const withPrefix = (prefix: string) => IDBKeyRange.bound(prefix, prefix + '\uffff');

export class IndexedDatabase<Table extends string> {
  private readonly name: string;
  private readonly tables: readonly Table[];
  private connection: Promise<IDBDatabase> | null = null;
  private refusesBlobs = false;

  constructor(name: string, tables: readonly Table[]) {
    this.name = name;
    this.tables = tables;
  }

  private connect(): Promise<IDBDatabase> {
    return (this.connection ??= new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('The browser does not open its storage.')), OPEN_TIMEOUT_MS);
      const request = indexedDB.open(this.name, DATABASE_VERSION);
      const forgetConnection = () => {
        this.connection = null;
      };
      request.onupgradeneeded = () => {
        for (const table of this.tables) request.result.createObjectStore(table);
      };
      request.onsuccess = () => {
        const database = request.result;
        clearTimeout(timeout);
        database.onclose = forgetConnection;
        database.onversionchange = () => {
          database.close();
          forgetConnection();
        };
        this.connection = Promise.resolve(database);
        resolve(database);
      };
      request.onerror = () => {
        clearTimeout(timeout);
        forgetConnection();
        reject(request.error);
      };
    }));
  }

  private async runTransaction<T>(
    table: Table,
    mode: 'readonly' | 'readwrite',
    operation: Operation<T>,
    { commitsEarly = false }: { commitsEarly?: boolean } = {},
  ): Promise<T> {
    const database = await this.connect();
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
          returned.then(() => this.runTransaction(table, mode, operation, { commitsEarly })).then(resolve, reject);
        else reject(failure ?? transaction.error);
      };
      if (commitsEarly) transaction.commit?.();
    });
  }

  private read<T>(table: Table, operation: Operation<T>) {
    return this.runTransaction(table, 'readonly', operation);
  }

  private async write<T>(table: Table, operation: Operation<T>): Promise<void> {
    await this.runTransaction(table, 'readwrite', operation, { commitsEarly: true });
  }

  async get<T>(table: Table, key: string, isExpected: Guard<T>): Promise<T | undefined> {
    const value = await this.getUnchecked(table, key);
    return isExpected(value) ? value : undefined;
  }

  async getUnchecked(table: Table, key: string): Promise<unknown> {
    return unpackBlobs(await this.read<unknown>(table, (objects) => objects.get(key)));
  }

  async put(table: Table, key: string, value: unknown): Promise<void> {
    const accepted = this.refusesBlobs ? await packBlobs(value) : value;
    try {
      await this.write(table, (objects) => objects.put(accepted, key));
    } catch (e) {
      const packed = errorName(e) === 'QuotaExceededError' ? accepted : await packBlobs(accepted);
      if (packed === accepted) throw e;
      await this.write(table, (objects) => objects.put(packed, key));
      this.refusesBlobs = true;
    }
  }

  async update(table: Table, key: string, change: (previous: unknown) => unknown): Promise<void> {
    await this.runTransaction<unknown>(table, 'readwrite', (objects) => {
      const request: IDBRequest<unknown> = objects.get(key);
      request.onsuccess = () => {
        const changed = change(request.result);
        if (changed !== undefined) objects.put(changed, key);
      };
      return request;
    });
  }

  remove(table: Table, key: string): Promise<void> {
    return this.write(table, (objects) => objects.delete(key));
  }

  async keys(table: Table, prefix = ''): Promise<string[]> {
    const range = prefix ? withPrefix(prefix) : undefined;
    return (await this.read(table, (objects) => objects.getAllKeys(range))).filter(isString);
  }

  async getByPrefix<T>(table: Table, prefix: string, isExpected: Guard<T>): Promise<[key: string, value: T][]> {
    const range = withPrefix(prefix);
    const [foundKeys, values] = await Promise.all([
      this.read(table, (objects) => objects.getAllKeys(range)),
      this.read<unknown[]>(table, (objects) => objects.getAll(range)),
    ]);
    return foundKeys.flatMap((key, i): [string, T][] => {
      const value = unpackBlobs(values[i]);
      return isString(key) && isExpected(value) ? [[key, value]] : [];
    });
  }
}
