import { createHash } from 'node:crypto';
import showcase from '../../catalog/showcase.json';
import type { CatalogIndex, CatalogNames } from '../emulator/games/catalog.ts';
import { assignSlugs, slugInitial, slugSortKey } from '../emulator/games/game-addresses.ts';
import { isGameEdition, isPublishedEntry } from '../emulator/games/game.ts';
import type { GameEdition, PublishedEntry } from '../emulator/games/game.ts';
import { isRecord, isString, isStringList } from '../shared/guards.ts';
import { sharePictureName } from './share-picture-name.ts';

type CompleteEntry = PublishedEntry & Required<Pick<GameEdition, 'size' | 'sum' | 'screen' | 'still'>>;
type ArchiveEntry = Omit<CompleteEntry, 'slug'>;
export type GameEntry = CompleteEntry & { sharePicture: string };

const GAMES_PER_PAGE = 100;
const ARCHIVE_DOWNLOAD_PREFIX = /^https:\/\/archive\.org\/(download|cors)\//;

const isArchiveEntry = (v: unknown): v is ArchiveEntry =>
  isRecord(v) &&
  isPublishedEntry({ ...v, slug: '' }) &&
  typeof v.size === 'number' &&
  [v.sum, v.screen, v.still].every(isString) &&
  (v.in === undefined || (isRecord(v.in) && Object.values(v.in).every(isGameEdition)));

const untypedCatalogFiles = import.meta.glob<unknown>('../../catalog/{archive,hidden}.json', {
  eager: true,
  import: 'default',
});
const archive = untypedCatalogFiles['../../catalog/archive.json'];
if (
  !isRecord(archive) ||
  !isString(archive.base) ||
  !Array.isArray(archive.games) ||
  !archive.games.every(isArchiveEntry)
)
  throw new Error('catalog/archive.json is not a list of games');
const { base, games: archiveGames } = archive;

const changedPacks = untypedCatalogFiles['../../catalog/hidden.json'];
const hiddenPacks = isStringList(changedPacks) ? changedPacks : [];

function isFromCheckedPack(edition: GameEdition): boolean {
  const url = edition.file.startsWith('https:') ? edition.file : base + edition.file;
  const pathInArchive = decodeURIComponent(url).replace(ARCHIVE_DOWNLOAD_PREFIX, '');
  return !hiddenPacks.some((pack) => pathInArchive.startsWith(pack));
}

function withCheckedEditions(entry: ArchiveEntry): ArchiveEntry {
  if (!entry.in) return entry;
  const checked = Object.entries(entry.in).filter(([, edition]) => isFromCheckedPack(edition));
  return { ...entry, in: Object.fromEntries(checked) };
}

export const games: GameEntry[] = assignSlugs(archiveGames.filter(isFromCheckedPack).map(withCheckedEditions))
  .map((entry) => ({ entry, sortKey: slugSortKey(entry.slug) }))
  .sort((a, b) => (a.sortKey < b.sortKey ? -1 : 1))
  .map(({ entry }) => ({ ...entry, sharePicture: sharePictureName(entry) }));

export const gameCount = games.length;

const publishedEntries = games.map(({ sharePicture: _sharePicture, ...entry }) => entry);

const version = createHash('sha256')
  .update(JSON.stringify([GAMES_PER_PAGE, base, publishedEntries]))
  .digest('hex')
  .slice(0, 10);

const pages: CompleteEntry[][] = [];
for (let i = 0; i < gameCount; i += GAMES_PER_PAGE) pages.push(publishedEntries.slice(i, i + GAMES_PER_PAGE));

const letters: CatalogIndex['letters'] = [];
games.forEach((game, i) => {
  const initial = slugInitial(game.slug);
  if (letters.at(-1)?.[0] !== initial) letters.push([initial, i]);
});

export const catalogIndex: CatalogIndex = {
  version,
  total: gameCount,
  per: GAMES_PER_PAGE,
  base,
  letters,
  first: pages.flatMap((page) => page[0]?.slug ?? []),
  popular: showcase.map((showcaseGame): CatalogIndex['popular'][number] => {
    const i = games.findIndex((game) => game.sum === showcaseGame.sum);
    return [i, games[i]?.slug ?? null, games[i]?.in ?? null];
  }),
};

function titlesInOtherLanguages(game: GameEntry): Record<string, string> | undefined {
  const titles = Object.entries(game.in ?? {}).flatMap(([language, { title }]): [string, string][] =>
    title && title !== game.title ? [[language, title]] : [],
  );
  return titles.length ? Object.fromEntries(titles) : undefined;
}

const makers = [...new Set(games.map((game) => game.maker ?? ''))];
const names: CatalogNames = {
  titles: games.map((game) => game.title),
  makers,
  by: games.map((game) => makers.indexOf(game.maker ?? '')),
  adult: games.flatMap((game, i) => (game.adult ? [i] : [])),
  also: Object.fromEntries(
    games.flatMap((game, i) => {
      const titles = titlesInOtherLanguages(game);
      return titles ? [[i, titles]] : [];
    }),
  ),
};

export const catalogFiles: Record<string, unknown> = {
  index: catalogIndex,
  names,
  ...Object.fromEntries(pages.map((page, i) => [i, page])),
};
