// The list of games that comes with the site. tools/library makes it, a JSON file:
//
//   { "base": "https://archive.org/download/ITEM/PACK.zip/",
//     "games": [{ "title": "Snake", "file": "snake.jar", "size": 61440, "sum": "q1Zk…",
//                 "maker": "Nokia", "screen": "240x320", "attrs": { "Level-Count": "9" } }] }
//
// `file` is relative to `base` or an address. `sum` is the fingerprint of the JAR (`sumOf` in
// index.js): what comes back is played only if it is that very file. Without `size` and `sum`, or
// from a server that is not in js/hosts.js, a game is refused. `attrs` is what its .jad file said,
// `adult` marks a game the visitor is warned about first. `in` has the files of the same game in other
// languages, { "it": { "title", "file", "size", "sum", … } }: who has the browser in one of them gets that.
//
// The site is built with that list cut into pages (src/list.js), and only those the visitor comes
// near are fetched. `List` stands for the whole: it has a length and an `at(k)` like an array.
import { allowed, answers } from '../hosts.js';
import { key } from './names.js';

/** The language the browser is in, `it`. */
export const tongue = () => navigator.language?.split('-')[0].toLowerCase() ?? 'en';
/** The game as a visitor with this language gets it. Its address stays that of the English one. */
export function edition({ in: all, ...g }, language = tongue()) {
  if (!all?.[language]) return g;
  const { attrs, still, ...rest } = g; // these belong to the file
  return { ...rest, ...all[language] };
}

export class List {
  /** `index` is what src/list.js wrote into the page; `folder` is where the pages are. */
  constructor(index, folder, source) {
    Object.assign(this, { ...index, folder, source: { ...source, base: index.base }, length: index.total, pages: new Map(), coming: new Map(), ids: new Map(), words: null });
    this.keys = index.first.map(key);
  }
  async #get(file) {
    let r;
    try { r = await fetch(new URL(`${this.version}/${file}.json`, this.folder)); } catch { throw Object.assign(new Error('Could not load the list of games.'), { offline: true }); }
    // The site has a newer list, and the page is from before.
    if (!r.ok) throw Object.assign(new Error('There is a newer list of games.'), { old: r.status === 404 });
    return r.json();
  }
  /** The game that stands at `k`. Until its page is here, one that is `pending`, with a title if the names are known. */
  at(k) {
    const had = this.pages.get(Math.floor(k / this.per))?.[k % this.per], w = this.words;
    return had ?? { nth: k, pending: true, ...(w && { title: w.also?.[k]?.[tongue()] ?? w.titles[k], maker: w.makers[w.by[k]] || undefined, adult: w.grown.has(k) }) };
  }
  /** Fetches the page `k` stands on. */
  load(k) {
    const p = Math.floor(k / this.per);
    if (!this.coming.has(p)) this.coming.set(p, this.#get(p).then((all) => {
      this.pages.set(p, all.map((x, i) => { const g = edition(x), nth = p * this.per + i, id = `${this.source.id}/${g.file}`; this.ids.set(id, nth); return { ...g, id, nth, source: this.source }; }));
    }).catch((e) => { this.coming.delete(p); throw e; }));
    return this.coming.get(p);
  }
  /** Where a game stands, as far as that is known without asking. */
  where({ nth, id }) { return nth ?? this.ids.get(id) ?? -1; }
  /** The game with that address, or undefined. */
  async find(slug) {
    if (!slug) return undefined;
    const want = key(slug), p = this.keys.findLastIndex((k) => k <= want);
    if (p < 0) return undefined;
    await this.load(p * this.per);
    return this.pages.get(p).find((g) => g.slug === slug);
  }
  /** The names of all games: { titles, makers, by, adult, also }. `by` has the number of each game's maker; the maker '' is not known. `also` has the names in other languages, { 17: { it: '…' } }. */
  names() { return this.asked ??= this.#get('names').then((w) => (this.words = { ...w, grown: new Set(w.adult) })).catch((e) => { this.asked = null; throw e; }); }
  /** The games of one maker, in the same order. */
  async of(maker) {
    const w = await this.names(), m = w.makers.indexOf(maker), all = w.by.flatMap((b, k) => (b === m ? [k] : [])), list = this;
    return { length: all.length, at: (k) => list.at(all[k]), load: (k) => list.load(all[k]), where: (g) => { const n = list.where(g); return n < 0 ? all.findIndex((k) => w.titles[k] === g.title) : all.indexOf(n); } };
  }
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
