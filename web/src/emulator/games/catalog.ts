// The list of games that comes with the site. tools/library makes it, a JSON file:
//
//   { "base": "https://archive.org/download/ITEM/PACK.zip/",
//     "games": [{ "title": "Snake", "file": "snake.jar", "size": 61440, "sum": "q1Zk…",
//                 "maker": "Nokia", "screen": "240x320", "attrs": { "Level-Count": "9" } }] }
//
// `file` is relative to `base` or an address. `sum` is the fingerprint of the JAR (`sumOf` in
// index.ts): what comes back is played only if it is that very file. Without `size` and `sum`, or
// from a server that is not in js/hosts.ts, a game is refused. `attrs` is what its .jad file said,
// `adult` marks a game the visitor is warned about first. `in` has the files of the same game in other
// languages, { "it": { "title", "file", "size", "sum", … } }: who has the browser in one of them, or chose it, gets that.
// `turn` says that a game is drawn sideways, and which way it has to be turned (turn.ts).
// `speaks` are the languages of a file that goes by the phone's, or that asks for one itself (`asks`); English where it is not there.
//
// The site is built with that list cut into pages (src/list.ts), and only those the visitor comes
// near are fetched. `List` stands for the whole: it has a length and an `at(k)` like an array.
import { allowed, answers } from './allowed-hosts.ts';
import { key, plain } from './game-addresses.ts';
import { read, write, lasting } from '../storage/web-storage.ts';
import { Trouble, json, online, nameOf } from '../../shared/errors.ts';
import { isNumber, isText, isTexts, listOf, mapOf, recordOf } from '../../shared/guards.ts';
import type { Is } from '../../shared/guards.ts';
import { isListed, isRelease } from './game.ts';
import type { CatalogSource, Game, Line, ListGame, Listed, Pending, Release } from './game.ts';

/** What the visitor chose for single games, { 'bounce': 'it' } by their addresses. */
const CHOSEN = 'jasm.languages';
const kept = () => (globalThis.document ? read(lasting, CHOSEN, mapOf(isText)) : undefined);
let chosen = kept() ?? {};
function choose(slug: string, language: string) {
  chosen = { ...(kept() ?? chosen), [slug]: language }; // another tab may have added some
  write(lasting, CHOSEN, chosen); // where that is refused it holds until the page goes
}
/** The language for the game with this address: the one chosen for it, or the browser's, `it`. */
export const tongue = (slug?: string): string =>
  (slug && chosen[slug]) || (navigator.language?.split('-')[0]?.toLowerCase() ?? 'en');
/** The game as a visitor with this language gets it. Its address stays that of the English one. */
export function edition<S extends string | undefined>(
  { in: all, slug, ...g }: Line & { slug: S },
  language = tongue(slug),
): Omit<Line, 'in'> & { slug: S } {
  const other = all?.[language];
  if (!other) return { ...g, slug };
  const { attrs: _a, still: _s, speaks: _l, asks: _q, turn: _t, ...rest } = g; // these belong to the file
  return { ...rest, slug, ...other, title: other.title ?? g.title };
}
/**
 * What there is to choose from for a game of the list, one line for each language: [{ language, all, file }]. `all` has
 * more than one where a file asks for the language itself, which nobody can answer for it.
 */
export interface Speech {
  language: string;
  all: string[];
  file: string;
}
export function languages({ in: other = {}, ...g }: Line): Speech[] {
  const out: Speech[] = [];
  const add = (e: Release, speaks: string[]) => {
    if (!e.asks) out.push(...speaks.map((l) => ({ language: l, all: [l], file: e.file })));
    else {
      const had = out.find((o) => o.file === e.file);
      if (had) had.all.push(...speaks);
      else out.push({ language: speaks[0] ?? 'en', all: [...speaks], file: e.file });
    }
  };
  add(g, g.speaks ?? ['en']);
  for (const [l, e] of Object.entries(other)) add(e, [l]);
  return out;
}

/** The start of the list, which src/list.ts writes: `first` are the addresses of the first game of each page. */
export interface Index {
  version: string;
  total: number;
  /** Games on a page. */
  per: number;
  base: string;
  /** Where each letter begins. */
  letters: [string, number][];
  first: string[];
  /** Where the well-known games stand, -1 for one that is not there; its address and its files in other languages. */
  popular: [number, string | null, Record<string, Release> | null][];
}
/** The names of all games. `by` has the number of each game's maker; the maker '' is not known. `also` has the names in other languages, { 17: { it: '…' } }. */
export interface Names {
  titles: string[];
  makers: string[];
  by: number[];
  adult: number[];
  also?: Record<string, Record<string, string>>;
}
const isLetter = (v: unknown): v is [string, number] =>
  Array.isArray(v) && v.length === 2 && isText(v[0]) && isNumber(v[1]);
const isPopular = (v: unknown): v is Index['popular'][number] =>
  Array.isArray(v) && isNumber(v[0]) && (v[1] === null || isText(v[1])) && (v[2] === null || mapOf(isRelease)(v[2]));
const isPage = listOf(isListed);
const isNames = recordOf<Names>(
  { titles: isTexts, makers: isTexts, by: listOf(isNumber), adult: listOf(isNumber) },
  { also: mapOf(mapOf(isText)) },
);
const isCount = (v: unknown): v is number => isNumber(v) && v > 0;
/** Whether this is what src/list.ts writes for the start of the list. */
export const isIndex: Is<Index> = recordOf<Index>(
  {
    version: isText,
    total: isCount,
    per: isCount,
    base: isText,
    letters: listOf(isLetter),
    first: isTexts,
    popular: listOf(isPopular),
  },
  {},
);
/** Some games in an order, of which not all are here: the whole list, or those of one maker. */
export interface Shelf {
  readonly length: number;
  at(k: number): Game | Pending;
  load?(k: number): Promise<void>;
  where?(g: Pick<Game, 'id' | 'title'> & { nth?: number }): number;
}

/** Whether the site has a newer list by now, and this page is from before. */
export const isOld = (e: unknown): boolean => e instanceof Trouble && e.status === 404;

export class List implements Shelf {
  readonly length: number;
  readonly per: number;
  readonly letters: Index['letters'];
  /** Goes up when the language of a game is changed. */
  turns = 0;
  /** The names of all games, once they were asked for. */
  words: (Names & { grown: Set<number> }) | null = null;
  readonly source: CatalogSource;
  private readonly version: string;
  private readonly folder: URL;
  private readonly keys: string[];
  private readonly pages = new Map<number, ListGame[]>();
  private readonly coming = new Map<number, Promise<void>>();
  private readonly ids = new Map<string, number>();
  private asked: Promise<Names> | null = null;
  /** `index` is what src/list.ts wrote into the page; `folder` is where the pages are. */
  constructor(index: Index, folder: URL, source: CatalogSource) {
    this.length = index.total;
    this.per = index.per;
    this.letters = index.letters;
    this.version = index.version;
    this.folder = folder;
    this.source = { ...source, base: index.base };
    this.keys = index.first.map(key);
  }
  #get<T>(file: string | number, is: Is<T>): Promise<T> {
    return json(new URL(`${this.version}/${file}.json`, this.folder), is);
  }
  /** The game that stands at `k`. Until its page is here, one that is `pending`, with a title if the names are known. */
  at(k: number): ListGame | Pending {
    const had = this.pages.get(Math.floor(k / this.per))?.[k % this.per];
    const w = this.words;
    return (
      had ?? {
        nth: k,
        pending: true,
        ...(w && {
          title: w.also?.[k]?.[tongue(plain(w.titles[k] ?? ''))] ?? w.titles[k],
          maker: w.makers[w.by[k] ?? -1] || undefined,
          adult: w.grown.has(k),
        }),
      }
    );
  }
  /** Fetches the page `k` stands on. */
  load(k: number): Promise<void> {
    const p = Math.floor(k / this.per);
    let c = this.coming.get(p);
    if (!c) {
      c = this.#get(p, isPage)
        .then((all) => {
          this.pages.set(
            p,
            all.map((x, i) => this.#game(x, p * this.per + i)),
          );
        })
        .catch((e: unknown) => {
          this.coming.delete(p);
          throw e;
        });
      this.coming.set(p, c);
    }
    return c;
  }
  /** A line of the list as the visitor gets it; `whole` is the line, with all its languages. */
  #game(x: Listed, nth: number): ListGame {
    const g = edition(x);
    const id = `${this.source.id}/${g.file}`;
    this.ids.set(id, nth);
    return { ...g, id, nth, source: this.source, whole: x };
  }
  /** Changes the language of a game and answers what it is now. */
  speak(g: ListGame, language: string): ListGame {
    choose(g.slug, language);
    this.turns++;
    const now = this.#game(g.whole, g.nth);
    const page = this.pages.get(Math.floor(g.nth / this.per));
    if (page) page[g.nth % this.per] = now;
    return now;
  }
  /** Where a game stands, as far as that is known without asking. */
  where({ nth, id }: { nth?: number; id: string }): number {
    return nth ?? this.ids.get(id) ?? -1;
  }
  /** The game with that address, or undefined. */
  async find(slug: string | undefined): Promise<ListGame | undefined> {
    if (!slug) return undefined;
    const want = key(slug);
    const p = this.keys.findLastIndex((k) => k <= want);
    if (p < 0) return undefined;
    await this.load(p * this.per);
    return this.pages.get(p)?.find((g) => g.slug === slug);
  }
  names(): Promise<Names> {
    return (this.asked ??= this.#get('names', isNames)
      .then((w) => (this.words = { ...w, grown: new Set(w.adult) }))
      .catch((e: unknown) => {
        this.asked = null;
        throw e;
      }));
  }
  /** The games of one maker, in the same order. */
  async of(maker: string): Promise<Shelf> {
    const w = await this.names();
    const m = w.makers.indexOf(maker);
    const all = w.by.flatMap((b, k) => (b === m ? [k] : []));
    return {
      length: all.length,
      at: (k) => this.at(all[k] ?? 0),
      load: (k) => this.load(all[k] ?? 0),
      where: (g) => {
        const n = this.where(g);
        return n < 0 ? all.findIndex((k) => w.titles[k] === g.title) : all.indexOf(n);
      },
    };
  }
}
const LONG = 20000; // how long the server may send nothing
/** What an answer of the Archive other than the file means: it will not have it again soon, or it is in trouble itself. */
const refusal = (status: number) =>
  new Trouble([401, 403, 404, 410, 451].includes(status) ? 'gone' : 'away', `The Internet Archive answered ${status}.`);
/** The JAR's bytes. `on` hears how much of them has come, 0 to 1. */
export async function open(
  s: CatalogSource,
  g: Pick<Game, 'file' | 'sum' | 'size'>,
  on?: (part: number) => void,
): Promise<ArrayBuffer> {
  const url = /^https:/.test(g.file) ? g.file : (s.base ?? '') + g.file.split('/').map(encodeURIComponent).join('/');
  const { size } = g;
  if (!g.sum || !size) throw new Trouble('gone', 'This game is no longer on the list.');
  if (!allowed(url)) throw new Trouble('other', 'This game is not from a place this site trusts.');
  const stop = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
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
    if (!r.body) throw new TypeError('an answer without a body');
    const parts: Uint8Array<ArrayBuffer>[] = [];
    const from = r.body.getReader();
    for (;;) {
      const { done, value } = await from.read();
      if (done) break;
      alive();
      parts.push(value);
      n += value.length;
      if (n > size) {
        from.cancel().catch(() => {});
        break;
      } // not the file on the list, whatever it is
      on?.(n / size);
    }
    // When it is down for repairs it says so with a page, and calls that an answer.
    if (n !== size && (!n || /^\s*</.test(await new Blob(parts).slice(0, 64).text())))
      throw new Trouble('away', 'The Internet Archive sent a page in place of the game.');
    return await new Blob(parts).arrayBuffer();
  } catch (e) {
    if (nameOf(e) !== 'AbortError' && !(e instanceof TypeError)) throw e;
    throw new Trouble(
      !online() ? 'offline' : n ? 'cut' : 'away',
      n ? `The connection broke after ${n} of ${size} bytes.` : 'Could not reach the Internet Archive.',
      e,
    );
  } finally {
    clearTimeout(timer);
  }
}
