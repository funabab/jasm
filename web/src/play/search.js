// Finds games by what somebody remembers of the name. The names of the list are fetched when the
// search is opened for the first time. Two passes: names that have what was typed, letter by
// letter; then MiniSearch, whose index takes slips of the finger, words that belong together or
// not (`metalslug`, `spider man`) and words out of order.
import MiniSearch from 'minisearch';
import * as E from './engine.js';
import { tongue } from '../../js/sources/catalog.js';
import { plain as address } from '../../js/sources/names.js';

const norm = (s) =>
  s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’']/g, '');
const words = (s) => norm(s).match(/\p{L}+|\p{N}+/gu) ?? [];
/** The words of a name, and every two neighbours as one. */
const terms = (s) => {
  const w = words(s);
  return [...w, ...w.slice(1).map((x, i) => w[i] + x)];
};
// What people call a series, in place of its name.
const SHORT = {
  gta: 'grand theft auto',
  nfs: 'need for speed',
  pes: 'pro evolution soccer',
  cod: 'call of duty',
  mk: 'mortal kombat',
  sf: 'street fighter',
  pop: 'prince of persia',
  aoe: 'age of empires',
  dbz: 'dragon ball',
  lotr: 'lord of the rings',
  hp: 'harry potter',
  r6: 'rainbow six',
};

let ready = null;
let made = null;
const SMALL = new Set(['the', 'of', 'and', 'for', 'a', 'in', 'to', 'de', 'la']);
const known = {
  fields: ['title', 'maker', 'also'],
  tokenize: terms,
  processTerm: (t) => t,
  searchOptions: {
    tokenize: words,
    prefix: true,
    fuzzy: (t) => (t.length > 3 && !/\d/.test(t) ? 0.25 : false),
    boost: { title: 3 },
    weights: { fuzzy: 0.4, prefix: 0.7 },
  },
};
/** What there is to search in: every game as `{ title, maker }` with `nth` for the list's and all it has for the visitor's `own`. */
async function open(own) {
  const w = await (ready ??= E.list.names().catch((e) => {
    ready = null;
    throw e;
  }));
  if (made?.own === own && made.turns === E.list.turns) return made;
  // A game is found by its name in every language, and shown by the visitor's, or by that of the language chosen for it.
  const all = [
    ...own,
    ...w.titles.map((en, nth) => ({
      nth,
      title: (w.also?.[nth] && w.also[nth][tongue(address(en))]) ?? en,
      ...(w.also?.[nth] && { also: [en, ...Object.values(w.also[nth])].join(' ') }),
      maker: w.makers[w.by[nth]] || undefined,
      adult: w.grown.has(nth),
    })),
  ];
  const docs = all.map((g, id) => ({ id, title: g.title, maker: g.maker ?? '', also: g.also ?? '' }));
  const index = new MiniSearch(known);
  index.addAll(docs);
  const by = new Map();
  for (const g of all) if (g.maker) by.set(g.maker, (by.get(g.maker) ?? 0) + 1);
  return (made = {
    own,
    turns: E.list.turns,
    all,
    index,
    plain: all.map((g) => [norm(g.title), norm(g.maker ?? ''), norm(g.also ?? '')]),
    makers: [...by].map(([maker, n]) => ({ maker, n })).sort((a, b) => b.n - a.n || a.maker.localeCompare(b.maker)),
  });
}
/** `{ makers, games, near }` for what was typed; `near` when no name has it as it is. */
export async function search(typed, own) {
  const { all, index, plain, makers } = await open(own);
  const q = norm(typed.trim());
  const w = q.split(/\s+/).filter(Boolean);
  if (!w.length) return { makers: makers.slice(0, 24), games: [], near: false };
  // The name itself first, then names that have the words whole, then the rest; shorter names
  // before longer ones, so that Snake II comes before Snake 2005.
  const exact = (asked, query) =>
    all
      .map((g, id) => {
        const [t, m, o] = plain[id];
        if (!asked.every((x) => t.includes(x) || m.includes(x) || o.includes(x))) return null;
        const tw = t.split(/[^\p{L}\p{N}]+/u);
        const whole = asked.every((x) => tw.includes(x));
        return [
          id,
          t === query
            ? 0
            : whole && t.startsWith(query)
              ? 1
              : whole
                ? 2
                : t.startsWith(query)
                  ? 3
                  : tw.some((p) => p.startsWith(asked[0]))
                    ? 4
                    : asked.every((x) => t.includes(x))
                      ? 5
                      : 6,
          t.length,
        ];
      })
      .filter(Boolean)
      .sort((a, b) => a[1] - b[1] || a[2] - b[2])
      .map(([id]) => id);
  const long = w.flatMap((x) => SHORT[x]?.split(' ') ?? x);
  const found = new Set([...exact(w, q), ...(long.length > w.length ? exact(long, long.join(' ')) : [])]);
  const near = !found.size;
  if (found.size < 40 && q.length > 2) {
    // Small words are in too many names to say anything.
    const telling = long.filter((x) => !SMALL.has(x)).join(' ') || long.join(' ');
    // Among names equally near, the one with the least besides what was typed.
    const n = telling.split(' ').length;
    const boostDocument = (id) => n / Math.max(n, words(all[id].title).filter((x) => !SMALL.has(x)).length);
    let more = index.search(telling, { combineWith: 'AND', boostDocument });
    if (!more.length && !found.size) more = index.search(telling, { combineWith: 'OR', boostDocument }).slice(0, 12);
    for (const h of more) found.add(h.id);
  }
  const games = [...found].slice(0, 80).map((id) => all[id]);
  const by =
    q.length > 1
      ? makers
          .filter(({ maker }) => {
            const m = norm(maker);
            return m.startsWith(q) || m.split(/[^\p{L}\p{N}]+/u).some((p) => p.startsWith(q));
          })
          .slice(0, 2)
      : [];
  return { makers: by, games, near: near && !by.length };
}
