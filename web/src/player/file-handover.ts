// A game file on its way from the landing page to the player. The bytes wait in this browser's
// store and a note in the session says so: the note belongs to this tab and this site alone, so no
// link and no other site can bring a file. The player takes both away when it opens.
import * as store from '../emulator/storage/database.ts';
import { readItem, writeItem, removeItem, sessionStore } from '../emulator/storage/web-storage.ts';
import { isArrayBuffer, isNumber, isString, listOf, recordOf } from '../shared/guards.ts';
const NOTE = 'jasm.dropped'; // first.js reads it too
const isGiven = listOf(recordOf<{ name: string; bytes: ArrayBuffer }>({ name: isString, bytes: isArrayBuffer }, {}));
export async function give(files: File[]): Promise<void> {
  await store.put(
    'kv',
    'dropped',
    await Promise.all(files.map(async (f) => ({ name: f.name, bytes: await f.arrayBuffer() }))),
  );
  if (!writeItem(sessionStore, NOTE, 1)) throw new Error('The browser gives no access to its storage.');
}
/** The files that were given, or none. */
export async function take(): Promise<File[]> {
  if (!readItem(sessionStore, NOTE, isNumber)) return [];
  removeItem(sessionStore, NOTE);
  const all = await store.get('kv', 'dropped', isGiven).catch(() => null);
  await store.remove('kv', 'dropped').catch(() => {});
  return (all ?? []).map((f) => new File([f.bytes], f.name));
}
