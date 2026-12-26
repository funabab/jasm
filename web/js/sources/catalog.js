// The list of games that comes with the site, a JSON file made by tools/catalog.py:
//
//   { "base": "https://archive.org/download/ITEM/PACK.zip/",
//     "games": [{ "title": "Snake", "file": "snake.jar", "size": 61440, "sum": "q1Zk…",
//                 "maker": "Nokia", "screen": "240x320", "attrs": { "Level-Count": "9" } }] }
//
// `file` is relative to `base` or an address. `sum` is the fingerprint of the JAR (`sumOf` in
// index.js): what comes back is played only if it is that very file. Without `size` and `sum`, or
// from a server that is not in js/hosts.js, a game is refused. `attrs` is what its .jad file said.
import { allowed, answers } from '../hosts.js';

export async function list(s) {
  const r = await fetch(s.url);
  if (!r.ok) throw new Error(`The list of games answered ${r.status}.`);
  const d = await r.json();
  s.base = d.base;
  return d.games;
}
const LONG = 20000; // how long the server may send nothing
/** The JAR's bytes. `on` hears how much of them has come, 0 to 1. */
export async function open(s, g, on) {
  const url = /^https:/.test(g.file) ? g.file : s.base + g.file.split('/').map(encodeURIComponent).join('/');
  if (!g.sum || !g.size) throw new Error('This game is no longer on the list.');
  if (!allowed(url)) throw new Error('This game is not from a place this site trusts.');
  const stop = new AbortController();
  let timer; const alive = () => { clearTimeout(timer); timer = setTimeout(() => stop.abort(), LONG); };
  alive();
  try {
    const r = await fetch(url, { signal: stop.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!answers(r.url)) throw new Error('The Internet Archive sent this request somewhere else.');
    if (!r.ok) throw new Error(`The Internet Archive answered ${r.status}.`);
    const parts = [], from = r.body.getReader();
    let n = 0;
    for (;;) {
      const { done, value } = await from.read();
      if (done) break;
      alive(); parts.push(value); n += value.length;
      if (n > g.size) { from.cancel().catch(() => {}); break; } // not the file on the list, whatever it is
      on?.(n / g.size);
    }
    return await new Blob(parts).arrayBuffer();
  } catch (e) {
    if (e.name !== 'AbortError' && !(e instanceof TypeError)) throw e;
    throw Object.assign(new Error('Could not reach the Internet Archive.'), { offline: !navigator.onLine });
  } finally { clearTimeout(timer); }
}
