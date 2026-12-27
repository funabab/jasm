// Everything the app remembers, in IndexedDB: game files, saves, save states, sources, settings.
const NAME = 'bloody-jasm';
const TABLES = ['jars', 'saves', 'states', 'games', 'kv'];
// A browser may refuse to open it, and now and then one never answers. Then everything here fails, soon,
// and whoever asked goes on without; a page that waited would stay empty. If it opens after all, it is used from then on.
const LATE = 5000;
const SLOW = 15000;
let opened;
function db() {
  return (opened ??= new Promise((ok, no) => {
    const late = setTimeout(() => no(new Error('The browser does not open its storage.')), LATE);
    const r = indexedDB.open(NAME, 1);
    r.onupgradeneeded = () => {
      for (const t of TABLES) r.result.createObjectStore(t);
    };
    r.onsuccess = () => {
      const d = r.result;
      const again = () => {
        opened = null;
      };
      clearTimeout(late);
      // The visitor cleared what the site keeps, or the disk went away: the next to ask opens it anew.
      d.onclose = again;
      d.onversionchange = () => {
        d.close();
        again();
      };
      opened = Promise.resolve(d);
      ok(d);
    };
    r.onerror = () => {
      clearTimeout(late);
      opened = null;
      no(r.error);
    };
  }));
}
// A page that is left may be kept as it stands, for the way back. A transaction it has open stays open
// with it, and the next page waits for that without end (Safari does this). So whatever is open is
// dropped on leaving, and done again if the visitor comes back. Only a transaction that writes and
// needs no answer may be committed before it ends: Chrome then calls one complete that is still
// fetching a large value from the disk, and its answer would come too late.
const open = new Set();
let back = null; // on a page that was left: when it is shown again
globalThis.addEventListener?.('pagehide', () => {
  back = new Promise((ok) => addEventListener('pageshow', ok, { once: true }));
  for (const tx of open)
    try {
      tx.abort();
    } catch {
      /* it was about to end */
    }
});
async function run(table, mode, f, early) {
  const d = await db();
  return new Promise((ok, no) => {
    const tx = d.transaction(table, mode);
    const answer = f(tx.objectStore(table));
    const left = back;
    let wrong = null;
    open.add(tx);
    const late =
      mode === 'readonly' &&
      setTimeout(() => {
        wrong = new Error('The browser does not read its storage.');
        try {
          tx.abort();
        } catch {
          /* it has just ended */
        }
      }, SLOW);
    // Committed early, a transaction completes in Safari even if what it was to write was refused.
    if (early)
      answer.onerror = () => {
        wrong = answer.error;
      };
    tx.oncomplete = () => {
      clearTimeout(late);
      open.delete(tx);
      if (wrong) no(wrong);
      else ok(answer.result);
    };
    tx.onabort = () => {
      clearTimeout(late);
      open.delete(tx);
      if (back !== left) back.then(() => run(table, mode, f, early)).then(ok, no);
      else no(wrong ?? tx.error);
    };
    if (early) tx.commit?.();
  });
}
// Safari keeps no Blobs in a private window. There a Blob, or one in a field of the value, is kept as
// its bytes, and is a Blob again when it is read.
let plain = false;
const fields = (v) =>
  v && typeof v === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(v)) ? Object.entries(v) : [];
const bytes = async (b) => ({ blob: b.type, bytes: await b.arrayBuffer() });
const whole = (v) =>
  v?.bytes instanceof ArrayBuffer && typeof v.blob === 'string' ? new Blob([v.bytes], { type: v.blob }) : v;
async function pack(v) {
  if (v instanceof Blob) return bytes(v);
  const blobs = fields(v).filter(([, x]) => x instanceof Blob);
  return blobs.length
    ? { ...v, ...Object.fromEntries(await Promise.all(blobs.map(async ([k, b]) => [k, await bytes(b)]))) }
    : v;
}
function unpack(v) {
  const made = whole(v);
  if (made === v)
    for (const [k, x] of fields(v)) {
      const b = whole(x);
      if (b !== x) v[k] = b;
    }
  return made;
}
const read = (t, f) => run(t, 'readonly', f);
const write = (t, f) => run(t, 'readwrite', f, true).then(() => {});
export const get = (t, k) => read(t, (s) => s.get(k)).then(unpack);
export async function put(t, k, v) {
  if (plain) v = await pack(v);
  try {
    await write(t, (s) => s.put(v, k));
  } catch (e) {
    const p = e?.name === 'QuotaExceededError' ? v : await pack(v);
    if (p === v) throw e;
    await write(t, (s) => s.put(p, k));
    plain = true;
  }
}
/** Puts what `f` makes of the value there, with nothing in between; undefined leaves it. */
export const change = (t, k, f) =>
  run(t, 'readwrite', (s) => {
    const r = s.get(k);
    r.onsuccess = () => {
      const v = f(r.result);
      if (v !== undefined) s.put(v, k);
    };
    return r;
  }).then(() => {});
export const del = (t, k) => write(t, (s) => s.delete(k));
export const keys = (t) => read(t, (s) => s.getAllKeys());
export const all = (t) => read(t, (s) => s.getAll()).then((v) => v.map(unpack));
/** Keys that start with `p`, with their values. */
export async function under(t, p) {
  const range = IDBKeyRange.bound(p, p + '\uffff');
  const [k, v] = await Promise.all([read(t, (s) => s.getAllKeys(range)), read(t, (s) => s.getAll(range))]);
  return k.map((x, i) => [x, unpack(v[i])]);
}
/** Asks the browser not to clear saves when the disk fills up. */
export const settle = () => navigator.storage?.persist?.().catch(() => {});
