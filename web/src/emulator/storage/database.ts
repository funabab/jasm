import type { Guard } from '../../shared/guards.ts';
import { IndexedDatabase } from './indexed-database.ts';

const TABLES = ['jars', 'saves', 'states', 'games', 'kv'] as const;
export type Table = (typeof TABLES)[number];

const database = new IndexedDatabase<Table>('bloody-jasm', TABLES);

export const get = <T>(table: Table, key: string, isExpected: Guard<T>): Promise<T | undefined> =>
  database.get(table, key, isExpected);
export const getUnchecked = (table: Table, key: string): Promise<unknown> => database.getUnchecked(table, key);
export const put = (table: Table, key: string, value: unknown): Promise<void> => database.put(table, key, value);
export const update = (table: Table, key: string, change: (previous: unknown) => unknown): Promise<void> =>
  database.update(table, key, change);
export const remove = (table: Table, key: string): Promise<void> => database.remove(table, key);
export const keys = (table: Table): Promise<string[]> => database.keys(table);
export const getByPrefix = <T>(
  table: Table,
  prefix: string,
  isExpected: Guard<T>,
): Promise<[key: string, value: T][]> => database.getByPrefix(table, prefix, isExpected);

export const requestPersistence = (): void => void navigator.storage?.persist?.().catch(() => {});
