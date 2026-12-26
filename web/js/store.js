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
// A page that is left may be kept as it stands, for the way back. A transaction it has open stays open
// with it, and the next page waits for that without end (Safari does this). So whatever is open is
// dropped on leaving, and done again if the visitor comes back. Only a transaction that writes and
// needs no answer may be committed before it ends: Chrome then calls one complete that is still
// fetching a large value from the disk, and its answer would come too late.
const open = new Set();
let back = null; // on a page that was left: when it is shown again
globalThis.addEventListener?.('pagehide', () => { back = new Promise((ok) => addEventListener('pageshow', ok, { once: true })); for (const tx of open) try { tx.abort(); } catch { /* it was about to end */ } });
async function run(table, mode, f) {
  const d = await db();
  return new Promise((ok, no) => {
    const tx = d.transaction(table, mode), answer = f(tx.objectStore(table)), left = back;
    open.add(tx);
    tx.oncomplete = () => { open.delete(tx); ok(answer?.result); };
    tx.onabort = () => { open.delete(tx); if (back !== left) back.then(() => run(table, mode, f)).then(ok, no); else no(tx.error); };
    if (mode === 'readwrite' && !answer) tx.commit?.();
  });
}
const read = (t, f) => run(t, 'readonly', f), write = (t, f) => run(t, 'readwrite', (s) => { f(s); });
export const get = (t, k) => read(t, (s) => s.get(k));
export const put = (t, k, v) => write(t, (s) => s.put(v, k));
/** Puts what `f` makes of the value there, with nothing in between; undefined leaves it. */
export const change = (t, k, f) => run(t, 'readwrite', (s) => { const r = s.get(k); r.onsuccess = () => { const v = f(r.result); if (v !== undefined) s.put(v, k); }; return r; }).then(() => {});
export const del = (t, k) => write(t, (s) => s.delete(k));
export const keys = (t) => read(t, (s) => s.getAllKeys());
export const all = (t) => read(t, (s) => s.getAll());
/** Keys that start with `p`, with their values. */
export async function under(t, p) {
  const range = IDBKeyRange.bound(p, p + '\uffff');
  const [k, v] = await Promise.all([read(t, (s) => s.getAllKeys(range)), read(t, (s) => s.getAll(range))]);
  return k.map((x, i) => [x, v[i]]);
}
/** Asks the browser not to clear saves when the disk fills up. */
export const settle = () => navigator.storage?.persist?.().catch(() => {});
