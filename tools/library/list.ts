import fs from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { isPublishedEntry } from '../../web/src/emulator/games/game.ts';
import type { CatalogEntry, GameEdition } from '../../web/src/emulator/games/game.ts';
import { isNumber, isRecord, isString, listOf, mapOf, recordOf } from '../../web/src/shared/guards.ts';
import type { Guard } from '../../web/src/shared/guards.ts';
import { inRoot } from '../lib/paths.ts';

export interface Pack {
  size: number;
  sha1?: string;
}
export interface Catalog {
  base: string;
  packs: Record<string, Pack>;
  games: CatalogEntry[];
}
export interface ShowcaseGame {
  title: string;
  file: string;
  sum: string;
  opening?: Record<string, unknown>;
}

export const catalog: string = inRoot('web/catalog');

const isCompleteEntry = (value: unknown): value is CatalogEntry => {
  if (!isRecord(value)) return false;
  const withoutFaults = { ...structuredClone(value), slug: '' };
  return isPublishedEntry(withoutFaults) && isDeepStrictEqual(withoutFaults, { ...value, slug: '' });
};
const isCatalog = recordOf<Omit<Catalog, 'games'> & { games: unknown[] }>(
  { base: isString, packs: mapOf(recordOf<Pack>({ size: isNumber }, { sha1: isString })), games: Array.isArray },
  {},
);
const isShowcaseGame = recordOf<ShowcaseGame>(
  { title: isString, file: isString, sum: isString },
  { opening: isRecord },
);

export function readJson<T>(file: string, isExpected: Guard<T>): T {
  const value: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!isExpected(value)) throw new Error(`${file} does not hold what it should`);
  return value;
}

export function readList(): Catalog {
  const { games, ...rest } = readJson(`${catalog}/archive.json`, isCatalog);
  const entries = games.map((game) => {
    if (!isCompleteEntry(game)) throw new Error(`archive.json: something is wrong with ${JSON.stringify(game)}`);
    return game;
  });
  return { ...rest, games: entries };
}

export const readShowcase = (): ShowcaseGame[] => readJson(`${catalog}/showcase.json`, listOf(isShowcaseGame));

export const urlOf = (edition: GameEdition, base: string): string =>
  edition.file.startsWith('https:') ? edition.file : base + edition.file;

export const pathInArchive = (edition: GameEdition, base: string): string =>
  decodeURIComponent(urlOf(edition, base)).replace(/^https:\/\/archive\.org\/(download|cors)\//, '');

export const packOf = (edition: GameEdition, base: string): string =>
  pathInArchive(edition, base).replace(/^(.+?\.zip)\/.*/, '$1');
