import { Showcase } from '../../emulator/discovery/showcase.ts';
import type { ShowcaseGame } from '../../emulator/discovery/showcase.ts';
import { Catalog, isCatalogIndex } from '../../emulator/games/catalog.ts';
import type { GameSequence } from '../../emulator/games/catalog.ts';
import { FolderPermissionError } from '../../emulator/games/folder.ts';
import { slugInitial, slugify } from '../../emulator/games/game-addresses.ts';
import { editionFor } from '../../emulator/games/game-languages.ts';
import { isFolderSource } from '../../emulator/games/game.ts';
import type { AddedFilesSource, CatalogSource, FolderSource, Game, Source } from '../../emulator/games/game.ts';
import { listGames } from '../../emulator/games/sources.ts';
import * as store from '../../emulator/storage/database.ts';
import { AppError, errorMessage } from '../../shared/errors.ts';
import { fetchSiteJson } from '../../shared/site-files.ts';
import { SITE_ROOT } from '../address.ts';
import type { RequestedGame } from '../address.ts';

type Titled = { title: string };

export interface SourceContents {
  games: GameSequence | Game[];
  error?: string;
  needsPermission?: boolean;
}

const CATALOG_SOURCE: CatalogSource = { kind: 'catalog', id: 'archive', name: 'Internet Archive', fixed: true };
const ADDED_FILES: AddedFilesSource = { kind: 'mine', id: 'mine', name: 'Added files', fixed: true };

const catalogIndex = await loadCatalogIndex();
export const catalog = new Catalog(catalogIndex, new URL('catalog/', SITE_ROOT), CATALOG_SOURCE);

async function loadCatalogIndex() {
  const element = document.getElementById('list');
  if (element instanceof HTMLLinkElement) return fetchSiteJson(element.href, isCatalogIndex);
  const written: unknown = JSON.parse(element?.textContent ?? 'null');
  if (!isCatalogIndex(written))
    throw new AppError('site-file-missing', 'the list in the page is not what was expected');
  return written;
}

const compareTitles = new Intl.Collator('en', { numeric: true, sensitivity: 'base' }).compare;
const withoutArticle = (title: string) => title.replace(/^the /i, '');

export const titleInitial = (game: Titled): string => slugInitial(slugify(game.title));
export const sortByTitle = <G extends Titled>(games: G[]): G[] =>
  games
    .map((game) => ({ game, title: withoutArticle(game.title) }))
    .sort((a, b) => compareTitles(a.title, b.title))
    .map(({ game }) => game);

export const catalogGameId = (file: string): string => `${CATALOG_SOURCE.id}/${file}`;

const isList = (v: unknown): v is unknown[] => Array.isArray(v);
const addedFolders = async (): Promise<FolderSource[]> =>
  ((await store.get('kv', 'sources', isList).catch(() => null)) ?? []).filter(isFolderSource);

export const gameSources = async (): Promise<Source[]> => [CATALOG_SOURCE, ADDED_FILES, ...(await addedFolders())];

export async function readSource(source: Source): Promise<SourceContents> {
  if (source.kind === 'catalog') return { games: catalog };
  try {
    return { games: await listGames(source) };
  } catch (e) {
    return { games: [], error: errorMessage(e), needsPermission: e instanceof FolderPermissionError };
  }
}

export async function addFolder(folder: Omit<FolderSource, 'id'>): Promise<FolderSource> {
  const added: FolderSource = { ...folder, id: 's' + Date.now().toString(36) };
  await store.put('kv', 'sources', [...(await addedFolders()), added]);
  return added;
}

export async function removeFolder(id: string): Promise<void> {
  const remaining = (await addedFolders()).filter((folder) => folder.id !== id);
  await store.put('kv', 'sources', remaining);
}

export const popularGames = (): Promise<Game[]> =>
  Showcase.loadGames().then(
    (games) => games.flatMap((game, i) => asCatalogGame(game, catalogIndex.popular[i])),
    () => [],
  );

function asCatalogGame(
  game: Exclude<ShowcaseGame, { own: true }>,
  place: (typeof catalogIndex.popular)[number] | undefined,
): Game[] {
  const [position, slug, otherLanguages] = place ?? [];
  if (!slug) return [];
  const { opening, digits, source, id, ...entry } = game;
  const edition = editionFor({ ...entry, in: otherLanguages ?? undefined, slug });
  const editionId = edition.file === game.file ? id : catalogGameId(edition.file);
  return [{ ...edition, opening, digits, source, id: editionId, position }];
}

export const findRequestedGame = async ({ slug, id }: RequestedGame, ownGames: Game[]): Promise<Game | undefined> =>
  slug ? catalog.findBySlug(slug) : ownGames.find((game) => game.id === id);
