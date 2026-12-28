import { IndexedDatabase } from '../../web/src/emulator/storage/indexed-database.ts';
import type { JasmStorage } from './types.ts';

export interface BrowserStorageOptions {
  name?: string;
}

const DEFAULT_NAME = 'jasm-player';

export function browserStorage({ name = DEFAULT_NAME }: BrowserStorageOptions = {}): JasmStorage {
  const database = new IndexedDatabase(name, ['kept']);
  const isBytes = (v: unknown): v is Uint8Array => v instanceof Uint8Array;
  return {
    load: (key) => database.get('kept', key, isBytes),
    save: (key, value) => database.put('kept', key, value),
    remove: (key) => database.remove('kept', key),
    list: (prefix) => database.keys('kept', prefix),
  };
}
