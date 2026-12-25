// Everything the app remembers, in IndexedDB: game files, saves, save states, sources, settings.
const NAME = 'bloody-jasm', TABLES = ['jars', 'saves', 'states', 'games', 'kv'];
let opened;
function db() {
  return opened ??= new Promise((ok, no) => {
    const r = indexedDB.open(NAME, 1);
    r.onupgradeneeded = () => { for (const t of TABLES) r.result.createObjectStore(t); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
}
async function run(table, mode, f) {
  const d = await db();
  return new Promise((ok, no) => {
    const tx = d.transaction(table, mode), r = f(tx.objectStore(table));
    tx.oncomplete = () => ok(r?.result);
    tx.onerror = tx.onabort = () => no(tx.error);
  });
}
export const get = (t, k) => run(t, 'readonly', (s) => s.get(k));
export const put = (t, k, v) => run(t, 'readwrite', (s) => s.put(v, k));
/** Puts what `f` makes of the value there, with nothing in between; undefined leaves it. */
export const change = (t, k, f) => run(t, 'readwrite', (s) => { const r = s.get(k); r.onsuccess = () => { const v = f(r.result); if (v !== undefined) s.put(v, k); }; });
export const del = (t, k) => run(t, 'readwrite', (s) => s.delete(k));
export const keys = (t) => run(t, 'readonly', (s) => s.getAllKeys());
export const all = (t) => run(t, 'readonly', (s) => s.getAll());
/** Keys that start with `p`, with their values. */
export async function under(t, p) {
  const range = IDBKeyRange.bound(p, p + '\uffff');
  const [k, v] = await Promise.all([run(t, 'readonly', (s) => s.getAllKeys(range)), run(t, 'readonly', (s) => s.getAll(range))]);
  return k.map((x, i) => [x, v[i]]);
}
/** Asks the browser not to clear saves when the disk fills up. */
export const settle = () => navigator.storage?.persist?.().catch(() => {});
