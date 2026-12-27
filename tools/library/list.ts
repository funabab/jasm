// The list of games as the tools read it: web/catalog/archive.json, and the games of the landing page
// in showcase.json. Something in them that is not what it should be ends the tool.
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { isListed } from '../../web/src/emulator/games/game.ts';
import type { Line } from '../../web/src/emulator/games/game.ts';
import { isNumber, isRecord, isText, listOf, mapOf, recordOf } from '../../web/src/shared/guards.ts';
import type { Is } from '../../web/src/shared/guards.ts';

export const catalog: string = path.join(import.meta.dirname, '../../web/catalog');
/** A file of the Internet Archive that games of the list are in, as it was when they were checked. */
export interface Pack {
  size: number;
  sha1?: string;
}
export interface Catalog {
  base: string;
  packs: Record<string, Pack>;
  games: Line[];
}
/** A game of the landing page. `opening` is the way into play. */
export interface Shown {
  title: string;
  file: string;
  sum: string;
  opening?: Record<string, unknown>;
}

/** A line whose fields all are what they should be. The site's own guard takes out those that are not, so it looks at a copy. */
const isLine = (v: unknown): v is Line => {
  if (!isRecord(v)) return false;
  const copy = { ...structuredClone(v), slug: '' };
  return isListed(copy) && isDeepStrictEqual(copy, { ...v, slug: '' });
};
const isCatalog = recordOf<Omit<Catalog, 'games'> & { games: unknown[] }>(
  { base: isText, packs: mapOf(recordOf<Pack>({ size: isNumber }, { sha1: isText })), games: Array.isArray },
  {},
);
const isShown = recordOf<Shown>({ title: isText, file: isText, sum: isText }, { opening: isRecord });

/** What a JSON file holds, which `is` has to know. */
export function readJson<T>(file: string, is: Is<T>): T {
  const v: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!is(v)) throw new Error(`${file} does not hold what it should`);
  return v;
}
export function readList(): Catalog {
  const { games, ...rest } = readJson(`${catalog}/archive.json`, isCatalog);
  return {
    ...rest,
    games: games.map((g) => {
      if (!isLine(g)) throw new Error(`archive.json: something is wrong with ${JSON.stringify(g)}`);
      return g;
    }),
  };
}
export const readShowcase = (): Shown[] => readJson(`${catalog}/showcase.json`, listOf(isShown));
