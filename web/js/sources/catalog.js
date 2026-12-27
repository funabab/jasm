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
// languages, { "it": { "title", "file", "size", "sum", … } }: who has the browser in one of them, or chose it, gets that.
// `turn` says that a game is drawn sideways, and which way it has to be turned (turn.js).
// `speaks` are the languages of a file that goes by the phone's, or that asks for one itself (`asks`); English where it is not there.
//
// The site is built with that list cut into pages (src/list.js), and only those the visitor comes
// near are fetched. `List` stands for the whole: it has a length and an `at(k)` like an array.
import { allowed, answers } from '../hosts.js';
import { key, plain } from './names.js';
import { read, write, lasting, isRecord } from '../stored.js';
import { Trouble, json, online } from '../trouble.js';

/** What the visitor chose for single games, { 'bounce': 'it' } by their addresses. */
const CHOSEN = 'jasm.languages';
const kept = () => (globalThis.document ? read(lasting, CHOSEN, isRecord) : undefined);
let chosen = kept() ?? {};
function choose(slug, language) {
  chosen = { ...(kept() ?? chosen), [slug]: language }; // another tab may have added some
  write(lasting, CHOSEN, chosen); // where that is refused it holds until the page goes
}
/** The language for the game with this address: the one chosen for it, or the browser's, `it`. */
export const tongue = (slug) => (slug && chosen[slug]) || (navigator.language?.split('-')[0].toLowerCase() ?? 'en');
/** The game as a visitor with this language gets it. Its address stays that of the English one. */
export function edition({ in: all, ...g }, language = tongue(g.slug)) {
  if (!all?.[language]) return g;
  const { attrs, still, speaks, asks, turn, ...rest } = g; // these belong to the file
  return { ...rest, ...all[language] };
}
/**
 * What there is to choose from for a game of the list, one line for each language: [{ language, all, file }]. `all` has
 * more than one where a file asks for the language itself, which nobody can answer for it.
 */
export function languages({ in: other = {}, ...g }) {
  const out = [];
  const add = (e, speaks) => {
    if (!e.asks) out.push(...speaks.map((l) => ({ language: l, all: [l], file: e.file })));
    else {
      const had = out.find((o) => o.file === e.file);
      if (had) had.all.push(...speaks);
      else out.push({ language: speaks[0], all: [...speaks], file: e.file });
    }
  };
  add(g, g.speaks ?? ['en']);
  for (const [l, e] of Object.entries(other)) add(e, [l]);
  return out;
}

const isPage = (v) => Array.isArray(v) && v.every((g) => g?.title && g.file);
const isNames = (v) => [v?.titles, v?.makers, v?.by, v?.adult].every(Array.isArray);
/** Whether this is what src/list.js writes for the start of the list. */
export const isIndex = (v) =>
  [v?.first, v?.letters, v?.popular].every(Array.isArray) && v.total > 0 && v.per > 0 && typeof v.version === 'string';

export class List {
  /** `index` is what src/list.js wrote into the page; `folder` is where the pages are. */
  constructor(index, folder, source) {
    Object.assign(this, {
      ...index,
      folder,
      source: { ...source, base: index.base },
      length: index.total,
      pages: new Map(),
      coming: new Map(),
      ids: new Map(),
      words: null,
      turns: 0,
    });
    this.keys = index.first.map(key);
  }
  async #get(file, is) {
    try {
      return await json(new URL(`${this.version}/${file}.json`, this.folder), is);
    } catch (e) {
      throw Object.assign(e, { old: e.status === 404 });
    } // the site has a newer list, and the page is from before
  }
  /** The game that stands at `k`. Until its page is here, one that is `pending`, with a title if the names are known. */
  at(k) {
    const had = this.pages.get(Math.floor(k / this.per))?.[k % this.per];
    const w = this.words;
    return (
      had ?? {
        nth: k,
        pending: true,
        ...(w && {
          title: w.also?.[k]?.[tongue(plain(w.titles[k]))] ?? w.titles[k],
          maker: w.makers[w.by[k]] || undefined,
          adult: w.grown.has(k),
        }),
      }
    );
  }
  /** Fetches the page `k` stands on. */
  load(k) {
    const p = Math.floor(k / this.per);
    if (!this.coming.has(p))
      this.coming.set(
        p,
        this.#get(p, isPage)
          .then((all) => {
            this.pages.set(
              p,
              all.map((x, i) => this.#game(x, p * this.per + i)),
            );
          })
          .catch((e) => {
            this.coming.delete(p);
            throw e;
          }),
      );
    return this.coming.get(p);
  }
  /** A line of the list as the visitor gets it; `whole` is the line, with all its languages. */
  #game(x, nth) {
    const g = edition(x);
    const id = `${this.source.id}/${g.file}`;
    this.ids.set(id, nth);
    return { ...g, id, nth, source: this.source, whole: x };
  }
  /** Changes the language of a game and answers what it is now. */
  speak(g, language) {
    choose(g.slug, language);
    this.turns++;
    return (this.pages.get(Math.floor(g.nth / this.per))[g.nth % this.per] = this.#game(g.whole, g.nth));
  }
  /** Where a game stands, as far as that is known without asking. */
  where({ nth, id }) {
    return nth ?? this.ids.get(id) ?? -1;
  }
  /** The game with that address, or undefined. */
  async find(slug) {
    if (!slug) return undefined;
    const want = key(slug);
    const p = this.keys.findLastIndex((k) => k <= want);
    if (p < 0) return undefined;
    await this.load(p * this.per);
    return this.pages.get(p).find((g) => g.slug === slug);
  }
  /** The names of all games: { titles, makers, by, adult, also }. `by` has the number of each game's maker; the maker '' is not known. `also` has the names in other languages, { 17: { it: '…' } }. */
  names() {
    return (this.asked ??= this.#get('names', isNames)
      .then((w) => (this.words = { ...w, grown: new Set(w.adult) }))
      .catch((e) => {
        this.asked = null;
        throw e;
      }));
  }
  /** The games of one maker, in the same order. */
  async of(maker) {
    const w = await this.names();
    const m = w.makers.indexOf(maker);
    const all = w.by.flatMap((b, k) => (b === m ? [k] : []));
    const list = this;
    return {
      length: all.length,
      at: (k) => list.at(all[k]),
      load: (k) => list.load(all[k]),
      where: (g) => {
        const n = list.where(g);
        return n < 0 ? all.findIndex((k) => w.titles[k] === g.title) : all.indexOf(n);
      },
    };
  }
}
const LONG = 20000; // how long the server may send nothing
/** What an answer of the Archive other than the file means: it will not have it again soon, or it is in trouble itself. */
const refusal = (status) =>
  new Trouble([401, 403, 404, 410, 451].includes(status) ? 'gone' : 'away', `The Internet Archive answered ${status}.`);
/** The JAR's bytes. `on` hears how much of them has come, 0 to 1. */
export async function open(s, g, on) {
  const url = /^https:/.test(g.file) ? g.file : s.base + g.file.split('/').map(encodeURIComponent).join('/');
  if (!g.sum || !g.size) throw new Trouble('gone', 'This game is no longer on the list.');
  if (!allowed(url)) throw new Trouble('other', 'This game is not from a place this site trusts.');
  const stop = new AbortController();
  let timer;
  const alive = () => {
    clearTimeout(timer);
    timer = setTimeout(() => stop.abort(), LONG);
  };
  let n = 0;
  alive();
  try {
    const r = await fetch(url, { signal: stop.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!answers(r.url)) throw new Trouble('other', 'The Internet Archive sent this request somewhere else.');
    if (!r.ok) throw refusal(r.status);
    const parts = [];
    const from = r.body.getReader();
    for (;;) {
      const { done, value } = await from.read();
      if (done) break;
      alive();
      parts.push(value);
      n += value.length;
      if (n > g.size) {
        from.cancel().catch(() => {});
        break;
      } // not the file on the list, whatever it is
      on?.(n / g.size);
    }
    // When it is down for repairs it says so with a page, and calls that an answer.
    if (n !== g.size && (!n || /^\s*</.test(await new Blob(parts).slice(0, 64).text())))
      throw new Trouble('away', 'The Internet Archive sent a page in place of the game.');
    return await new Blob(parts).arrayBuffer();
  } catch (e) {
    if (e.name !== 'AbortError' && !(e instanceof TypeError)) throw e;
    throw new Trouble(
      !online() ? 'offline' : n ? 'cut' : 'away',
      n ? `The connection broke after ${n} of ${g.size} bytes.` : 'Could not reach the Internet Archive.',
      e,
    );
  } finally {
    clearTimeout(timer);
  }
}
