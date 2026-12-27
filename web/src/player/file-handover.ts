import * as store from '../emulator/storage/database.ts';
import { readItem, removeItem, sessionStore, writeItem } from '../emulator/storage/web-storage.ts';
import { isArrayBuffer, isNumber, isString, listOf, recordOf } from '../shared/guards.ts';

const HAS_FILES_KEY = 'jasm.dropped';
const FILES_KEY = 'dropped';
const isFileList = listOf(recordOf<{ name: string; bytes: ArrayBuffer }>({ name: isString, bytes: isArrayBuffer }, {}));

export async function handOverFiles(files: File[]): Promise<void> {
  const contents = await Promise.all(files.map(async (file) => ({ name: file.name, bytes: await file.arrayBuffer() })));
  await store.put('kv', FILES_KEY, contents);
  if (!writeItem(sessionStore, HAS_FILES_KEY, 1)) throw new Error('The browser gives no access to its storage.');
}

export async function takeHandedOverFiles(): Promise<File[]> {
  if (!readItem(sessionStore, HAS_FILES_KEY, isNumber)) return [];
  removeItem(sessionStore, HAS_FILES_KEY);
  const files = await store.get('kv', FILES_KEY, isFileList).catch(() => null);
  await store.remove('kv', FILES_KEY).catch(() => {});
  return (files ?? []).map(({ name, bytes }) => new File([bytes], name));
}
