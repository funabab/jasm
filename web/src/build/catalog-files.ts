// Cuts the list of games (catalog/archive.json) into files a visitor only fetches in part, when the
// site is built: pages of a hundred games in the order of the shelf, which the player loads as the
// visitor comes near them, and the names of all games with their makers, for the search. What the
// player has to know from the start, `index`, is written into its page, and is a file for the pages of the games. The files stand in a folder
// named after what is in them, so a page of an older list never mixes with a newer one.
import { createHash } from 'node:crypto';
import { address, key, letter } from '../emulator/games/game-addresses.ts';
import { card } from './share-picture-name.ts';
import showcase from '../../catalog/showcase.json';
import { isListed, isRelease } from '../emulator/games/game.ts';
import type { Listed, Release } from '../emulator/games/game.ts';
import type { Index, Names } from '../emulator/games/catalog.ts';
import { isRecord, isTexts, isText } from '../shared/guards.ts';

/** A game as the player gets it. `write.py` gives each of them all of this. */
type Line = Listed & Required<Pick<Release, 'size' | 'sum' | 'screen' | 'still'>>;
/** With the name of its picture. */
export type Entry = Line & { card: string };
type Raw = Omit<Line, 'slug'>;
const isRaw = (g: unknown): g is Raw =>
  isRecord(g) &&
  isListed({ ...g, slug: '' }) &&
  typeof g.size === 'number' &&
  [g.sum, g.screen, g.still].every(isText) &&
  (g.in === undefined || (isRecord(g.in) && Object.values(g.in).every(isRelease)));
// Not imported: TypeScript would work out the type of all four megabytes.
const read = (name: string, from: Record<string, unknown>) => from[`../../catalog/${name}.json`];

const PER = 100;
// Packs whose file in the Internet Archive is not the one that was checked (tools/library/watch-packs.ts). Their games wait until somebody has looked.
const catalog = import.meta.glob<unknown>('../../catalog/{archive,hidden}.json', { eager: true, import: 'default' });
const all = read('archive', catalog);
if (!isRecord(all) || !isText(all.base) || !Array.isArray(all.games) || !all.games.every(isRaw))
  throw new Error('catalog/archive.json is not a list of games');
const { base } = all;
const lost = read('hidden', catalog);
const hidden = isTexts(lost) ? lost : [];
const place = (g: Release) =>
  decodeURIComponent(/^https:/.test(g.file) ? g.file : base + g.file).replace(
    /^https:\/\/archive\.org\/(download|cors)\//,
    '',
  );
const there = (g: Release) => !hidden.some((p) => place(g).startsWith(p));
export const games: Entry[] = address(
  all.games
    .filter(there)
    .map((g) => (g.in ? { ...g, in: Object.fromEntries(Object.entries(g.in).filter(([, e]) => there(e))) } : g)),
)
  .map((g) => ({ g, by: key(g.slug) }))
  .sort((a, b) => (a.by < b.by ? -1 : 1))
  .map(({ g }) => ({ ...g, card: card(g) }));

export const total = games.length;
const lines = games.map(({ card: _card, ...g }) => g); // what the player gets of them
const version = createHash('sha256')
  .update(JSON.stringify([PER, base, lines]))
  .digest('hex')
  .slice(0, 10);
const makers = [...new Set(games.map((g) => g.maker ?? ''))];
const pages: Line[][] = [];
for (let i = 0; i < total; i += PER) pages.push(lines.slice(i, i + PER));
const letters: Index['letters'] = [];
games.forEach((g, i) => {
  const l = letter(g.slug);
  if (letters.at(-1)?.[0] !== l) letters.push([l, i]);
});

/** `first` has the address of the first game of each page; `popular` where the well-known games stand, in their order, or -1. */
export const index: Index = {
  version,
  total,
  per: PER,
  base,
  letters,
  first: pages.flatMap((p) => p[0]?.slug ?? []),
  popular: showcase.map((s): Index['popular'][number] => {
    const i = games.findIndex((g) => g.sum === s.sum);
    return [i, games[i]?.slug ?? null, games[i]?.in ?? null];
  }),
};
const names: Names = {
  titles: games.map((g) => g.title),
  makers,
  by: games.map((g) => makers.indexOf(g.maker ?? '')),
  adult: games.flatMap((g, i) => (g.adult ? [i] : [])),
  also: Object.fromEntries(
    games.flatMap((g, i) => {
      const t = Object.entries(g.in ?? {}).flatMap(([l, e]) => (e.title && e.title !== g.title ? [[l, e.title]] : []));
      return t.length ? [[i, Object.fromEntries(t)]] : [];
    }),
  ),
};
export const files: Record<string, unknown> = {
  index, // for the pages of single games, which do not have it written in
  names,
  ...Object.fromEntries(pages.map((p, i) => [i, p])),
};
