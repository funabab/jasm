import { AppError } from '../../shared/errors.ts';
import { isNumber, isString, isStringList, listOf, mapOf, recordOf } from '../../shared/guards.ts';
import type { Guard } from '../../shared/guards.ts';
import { fetchSiteJson } from '../../shared/site-files.ts';
import { slugSortKey, slugify } from './game-addresses.ts';
import { editionFor, preferredLanguage, rememberLanguage } from './game-languages.ts';
import { isGameEdition, isPublishedEntry } from './game.ts';
import type { CatalogGame, CatalogSource, Game, GameEdition, PendingGame, PublishedEntry } from './game.ts';

type PopularGame = [position: number, slug: string | null, editions: Record<string, GameEdition> | null];

export interface CatalogIndex {
  version: string;
  total: number;
  per: number;
  base: string;
  letters: [initial: string, position: number][];
  first: string[];
  popular: PopularGame[];
}

export interface CatalogNames {
  titles: string[];
  makers: string[];
  by: number[];
  adult: number[];
  also?: Record<string, Record<string, string>>;
}

export interface GameSequence {
  readonly length: number;
  at(k: number): Game | PendingGame;
  load?(k: number): Promise<void>;
  indexOf?(game: Pick<Game, 'id' | 'title' | 'position'>): number;
}

const isPositiveNumber = (v: unknown): v is number => isNumber(v) && v > 0;
const isLetter = (v: unknown): v is CatalogIndex['letters'][number] =>
  Array.isArray(v) && v.length === 2 && isString(v[0]) && isNumber(v[1]);
const isPopularGame = (v: unknown): v is PopularGame =>
  Array.isArray(v) &&
  isNumber(v[0]) &&
  (v[1] === null || isString(v[1])) &&
  (v[2] === null || mapOf(isGameEdition)(v[2]));
const isCatalogPage = listOf(isPublishedEntry);
const isCatalogNames = recordOf<CatalogNames>(
  { titles: isStringList, makers: isStringList, by: listOf(isNumber), adult: listOf(isNumber) },
  { also: mapOf(mapOf(isString)) },
);
export const isCatalogIndex: Guard<CatalogIndex> = recordOf<CatalogIndex>(
  {
    version: isString,
    total: isPositiveNumber,
    per: isPositiveNumber,
    base: isString,
    letters: listOf(isLetter),
    first: isStringList,
    popular: listOf(isPopularGame),
  },
  {},
);

export const isOutdatedCatalog = (e: unknown): boolean => e instanceof AppError && e.httpStatus === 404;

export class Catalog implements GameSequence {
  readonly length: number;
  readonly pageSize: number;
  readonly letters: CatalogIndex['letters'];
  readonly source: CatalogSource;
  revision = 0;
  loadedNames: (CatalogNames & { adultPositions: Set<number> }) | null = null;
  private readonly version: string;
  private readonly folder: URL;
  private readonly firstSortKeys: string[];
  private readonly pages = new Map<number, CatalogGame[]>();
  private readonly pageRequests = new Map<number, Promise<void>>();
  private readonly positions = new Map<string, number>();
  private namesRequest: Promise<CatalogNames> | null = null;

  constructor(index: CatalogIndex, folder: URL, source: CatalogSource) {
    this.length = index.total;
    this.pageSize = index.per;
    this.letters = index.letters;
    this.version = index.version;
    this.folder = folder;
    this.source = { ...source, base: index.base };
    this.firstSortKeys = index.first.map(slugSortKey);
  }

  at(k: number): CatalogGame | PendingGame {
    return this.pages.get(this.pageOf(k))?.[k % this.pageSize] ?? this.pendingGame(k);
  }

  load(k: number): Promise<void> {
    const page = this.pageOf(k);
    let request = this.pageRequests.get(page);
    if (!request) {
      request = this.fetchPage(page).catch((e: unknown) => {
        this.pageRequests.delete(page);
        throw e;
      });
      this.pageRequests.set(page, request);
    }
    return request;
  }

  setLanguage(game: CatalogGame, language: string): CatalogGame {
    rememberLanguage(game.slug, language);
    this.revision++;
    const changed = this.toGame(game.whole, game.position);
    const page = this.pages.get(this.pageOf(game.position));
    if (page) page[game.position % this.pageSize] = changed;
    return changed;
  }

  indexOf({ position, id }: Pick<Game, 'id' | 'position'>): number {
    return position ?? this.positions.get(id) ?? -1;
  }

  async findBySlug(slug: string | undefined): Promise<CatalogGame | undefined> {
    if (!slug) return undefined;
    const sortKey = slugSortKey(slug);
    const page = this.firstSortKeys.findLastIndex((first) => first <= sortKey);
    if (page < 0) return undefined;
    await this.load(page * this.pageSize);
    return this.pages.get(page)?.find((game) => game.slug === slug);
  }

  loadNames(): Promise<CatalogNames> {
    return (this.namesRequest ??= this.fetchJson('names', isCatalogNames)
      .then((names) => (this.loadedNames = { ...names, adultPositions: new Set(names.adult) }))
      .catch((e: unknown) => {
        this.namesRequest = null;
        throw e;
      }));
  }

  async byMaker(maker: string): Promise<GameSequence> {
    const names = await this.loadNames();
    const makerNumber = names.makers.indexOf(maker);
    const positions = names.by.flatMap((number, position) => (number === makerNumber ? [position] : []));
    return {
      length: positions.length,
      at: (k) => this.at(positions[k] ?? 0),
      load: (k) => this.load(positions[k] ?? 0),
      indexOf: (game) => {
        const position = this.indexOf(game);
        return position < 0 ? positions.findIndex((p) => names.titles[p] === game.title) : positions.indexOf(position);
      },
    };
  }

  private pageOf(position: number): number {
    return Math.floor(position / this.pageSize);
  }

  private fetchJson<T>(name: string, isExpected: Guard<T>): Promise<T> {
    return fetchSiteJson(new URL(`${this.version}/${name}.json`, this.folder), isExpected);
  }

  private async fetchPage(page: number): Promise<void> {
    const entries = await this.fetchJson(`${page}`, isCatalogPage);
    const firstPosition = page * this.pageSize;
    this.pages.set(
      page,
      entries.map((entry, i) => this.toGame(entry, firstPosition + i)),
    );
  }

  private toGame(entry: PublishedEntry, position: number): CatalogGame {
    const edition = editionFor(entry);
    const id = `${this.source.id}/${edition.file}`;
    this.positions.set(id, position);
    return { ...edition, id, position, source: this.source, whole: entry };
  }

  private pendingGame(position: number): PendingGame {
    const names = this.loadedNames;
    if (!names) return { position, pending: true };
    const title = names.titles[position];
    const titlesInOtherLanguages = names.also?.[position];
    return {
      position,
      pending: true,
      title: titlesInOtherLanguages?.[preferredLanguage(slugify(title ?? ''))] ?? title,
      maker: names.makers[names.by[position] ?? -1] || undefined,
      adult: names.adultPositions.has(position),
    };
  }
}
