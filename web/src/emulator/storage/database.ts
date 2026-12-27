// Everything the app remembers, in IndexedDB: game files, saves, save states, sources, settings.
// It may have been written by an older version, or be damaged. So what is read has no type of itself:
// whoever reads says what it has to be (`is`, see shape.ts), and gets undefined for anything else.
import { isRecord, isBlob, isBuffer, isText } from '../../shared/guards.ts';
import type { Is } from '../../shared/guards.ts';
import { nameOf } from '../../shared/errors.ts';

const NAME = 'bloody-jasm';
const TABLES = ['jars', 'saves', 'states', 'games', 'kv'] as const;
export type Table = (typeof TABLES)[number];
// A browser may refuse to open it, and now and then one never answers. Then everything here fails, soon,
// and whoever asked goes on without; a page that waited would stay empty. If it opens after all, it is used from then on.
const LATE = 5000;
const SLOW = 15000;
let opened: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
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
const open = new Set<IDBTransaction>();
let back: Promise<unknown> | null = null; // on a page that was left: when it is shown again
globalThis.addEventListener?.('pagehide', () => {
  back = new Promise((ok) => addEventListener('pageshow', ok, { once: true }));
  for (const tx of open)
    try {
      tx.abort();
    } catch {
      /* it was about to end */
    }
});
async function run<T>(
  table: Table,
  mode: 'readonly' | 'readwrite',
  f: (s: IDBObjectStore) => IDBRequest<T>,
  early = false,
): Promise<T> {
  const d = await db();
  return new Promise((ok, no) => {
    const tx = d.transaction(table, mode);
    const answer = f(tx.objectStore(table));
    const left = back;
    let wrong: Error | null = null;
    open.add(tx);
    const late =
      mode === 'readonly'
        ? setTimeout(() => {
            wrong = new Error('The browser does not read its storage.');
            try {
              tx.abort();
            } catch {
              /* it has just ended */
            }
          }, SLOW)
        : undefined;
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
      if (back && back !== left) back.then(() => run(table, mode, f, early)).then(ok, no);
      else no(wrong ?? tx.error);
    };
    if (early) tx.commit?.();
  });
}
// Safari keeps no Blobs in a private window. There a Blob, or one in a field of the value, is kept as
// its bytes, and is a Blob again when it is read.
let plain = false;
const isPlain = (v: unknown): v is Record<string, unknown> => {
  if (!isRecord(v)) return false;
  const p: unknown = Object.getPrototypeOf(v);
  return p === Object.prototype || p === null;
};
const bytes = async (b: Blob) => ({ blob: b.type, bytes: await b.arrayBuffer() });
const whole = (v: unknown): unknown =>
  isRecord(v) && isBuffer(v.bytes) && isText(v.blob) ? new Blob([v.bytes], { type: v.blob }) : v;
async function pack(v: unknown): Promise<unknown> {
  if (isBlob(v)) return bytes(v);
  if (!isPlain(v) || !Object.values(v).some(isBlob)) return v;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) out[k] = isBlob(x) ? await bytes(x) : x;
  return out;
}
function unpack(v: unknown): unknown {
  const made = whole(v);
  if (made === v && isPlain(v)) for (const [k, x] of Object.entries(v)) v[k] = whole(x);
  return made;
}
const read = <T>(t: Table, f: (s: IDBObjectStore) => IDBRequest<T>) => run(t, 'readonly', f);
const write = <T>(t: Table, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<void> =>
  run(t, 'readwrite', f, true).then(() => {});
/** The value under `k` if there is one and it is what it has to be. */
export async function get<T>(t: Table, k: string, is: Is<T>): Promise<T | undefined> {
  const v = unpack(await read<unknown>(t, (s) => s.get(k)));
  return is(v) ? v : undefined;
}
/** The value under `k` whatever it is, to be put elsewhere or to know whether there is one. */
export const raw = (t: Table, k: string): Promise<unknown> => read<unknown>(t, (s) => s.get(k)).then(unpack);
export async function put(t: Table, k: string, v: unknown): Promise<void> {
  if (plain) v = await pack(v);
  try {
    await write(t, (s) => s.put(v, k));
  } catch (e) {
    const p = nameOf(e) === 'QuotaExceededError' ? v : await pack(v);
    if (p === v) throw e;
    await write(t, (s) => s.put(p, k));
    plain = true;
  }
}
/** Puts what `f` makes of the value there, with nothing in between; undefined leaves it. */
export const change = (t: Table, k: string, f: (was: unknown) => unknown): Promise<void> =>
  run<unknown>(t, 'readwrite', (s) => {
    const r: IDBRequest<unknown> = s.get(k);
    r.onsuccess = () => {
      const v = f(r.result);
      if (v !== undefined) s.put(v, k);
    };
    return r;
  }).then(() => {});
export const del = (t: Table, k: string): Promise<void> => write(t, (s) => s.delete(k));
export const keys = (t: Table): Promise<string[]> => read(t, (s) => s.getAllKeys()).then((all) => all.filter(isText));
/** Keys that start with `p`, with their values, of those that are what they have to be. */
export async function under<T>(t: Table, p: string, is: Is<T>): Promise<[string, T][]> {
  const range = IDBKeyRange.bound(p, p + '\uffff');
  const [k, v] = await Promise.all([read(t, (s) => s.getAllKeys(range)), read<unknown[]>(t, (s) => s.getAll(range))]);
  return k.flatMap((x, i): [string, T][] => {
    const one = unpack(v[i]);
    return isText(x) && is(one) ? [[x, one]] : [];
  });
}
/** Asks the browser not to clear saves when the disk fills up. */
export const settle = (): void => void navigator.storage?.persist?.().catch(() => {});
