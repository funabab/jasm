// A game file on its way from the landing page to the player. The bytes wait in this browser's
// store and a note in the session says so: the note belongs to this tab and this site alone, so no
// link and no other site can bring a file. The player takes both away when it opens.
import * as store from '../../js/store.js';
import { read, write, forget, passing } from '../../js/stored.js';
const NOTE = 'jasm.dropped'; // first.js reads it too
export async function give(files) {
  await store.put(
    'kv',
    'dropped',
    await Promise.all(files.map(async (f) => ({ name: f.name, bytes: await f.arrayBuffer() }))),
  );
  if (!write(passing, NOTE, 1)) throw new Error('The browser gives no access to its storage.');
}
/** The files that were given, or none. */
export async function take() {
  if (!read(passing, NOTE, Boolean)) return [];
  forget(passing, NOTE);
  const all = await store.get('kv', 'dropped').catch(() => null);
  await store.del('kv', 'dropped').catch(() => {});
  return (Array.isArray(all) ? all : [])
    .filter((f) => f?.bytes instanceof ArrayBuffer)
    .map((f) => new File([f.bytes], f.name));
}
