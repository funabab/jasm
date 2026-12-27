// Cuts the list of games (catalog/archive.json) into files a visitor only fetches in part, when the
// site is built: pages of a hundred games in the order of the shelf, which the player loads as the
// visitor comes near them, and the names of all games with their makers, for the search. What the
// player has to know from the start, `index`, is written into its page, and is a file for the pages of the games. The files stand in a folder
// named after what is in them, so a page of an older list never mixes with a newer one.
import { createHash } from 'node:crypto';
import { address, key, letter } from '../js/sources/names.js';
import { card } from './card.js';
import all from '../catalog/archive.json';
import showcase from '../catalog/showcase.json';

const PER = 100;
// Packs whose file in the Internet Archive is not the one that was checked (tools/watch.mjs). Their games wait until somebody has looked.
const [hidden = []] = Object.values(import.meta.glob('../catalog/hidden.json', { eager: true, import: 'default' }));
const place = (g) =>
  decodeURIComponent(/^https:/.test(g.file) ? g.file : all.base + g.file).replace(
    /^https:\/\/archive\.org\/(download|cors)\//,
    '',
  );
const there = (g) => !hidden.some((p) => place(g).startsWith(p));
export const games = address(
  all.games
    .filter(there)
    .map((g) => (g.in ? { ...g, in: Object.fromEntries(Object.entries(g.in).filter(([, e]) => there(e))) } : g)),
)
  .map((g) => [key(g.slug), g])
  .sort(([a], [b]) => (a < b ? -1 : 1))
  .map(([, g]) => ({ ...g, card: card(g) }));

export const total = games.length;
const lines = games.map(({ card: _card, ...g }) => g); // what the player gets of them
const version = createHash('sha256')
  .update(JSON.stringify([PER, all.base, lines]))
  .digest('hex')
  .slice(0, 10);
const makers = [...new Set(games.map((g) => g.maker ?? ''))];
const pages = [];
for (let i = 0; i < total; i += PER) pages.push(lines.slice(i, i + PER));
const letters = [];
games.forEach((g, i) => {
  const l = letter(g.slug);
  if (letters.at(-1)?.[0] !== l) letters.push([l, i]);
});

/** `first` has the address of the first game of each page; `popular` where the well-known games stand, in their order, or -1. */
export const index = {
  version,
  total,
  per: PER,
  base: all.base,
  letters,
  first: pages.map((p) => p[0].slug),
  popular: showcase.map((s) => {
    const i = games.findIndex((g) => g.sum === s.sum);
    return [i, games[i]?.slug, games[i]?.in];
  }),
};
export const files = {
  index, // for the pages of single games, which do not have it written in
  names: {
    titles: games.map((g) => g.title),
    makers,
    by: games.map((g) => makers.indexOf(g.maker ?? '')),
    adult: games.flatMap((g, i) => (g.adult ? [i] : [])),
    also: Object.fromEntries(
      games.flatMap((g, i) => {
        const t = Object.entries(g.in ?? {})
          .filter(([, e]) => e.title && e.title !== g.title)
          .map(([l, e]) => [l, e.title]);
        return t.length ? [[i, Object.fromEntries(t)]] : [];
      }),
    ),
  },
  ...Object.fromEntries(pages.map((p, i) => [i, p])),
};
