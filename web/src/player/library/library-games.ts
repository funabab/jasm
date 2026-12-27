import type { GameSequence } from '../../emulator/games/catalog.ts';
import type { Game, PendingGame, PlayedGame, Source } from '../../emulator/games/game.ts';
import { gameSources, readSource, sortByTitle } from '../games/game-list.ts';
import type { SourceContents } from '../games/game-list.ts';

export type ShelfGame = Game & Partial<Pick<PlayedGame, 'last' | 'thumb'>>;
export type GameOrPending = ShelfGame | PendingGame;
export type GameList = GameSequence | ShelfGame[];
interface LoadedSource extends SourceContents {
  source: Source;
}

export const libraryGames: {
  sources: LoadedSource[];
  own: Game[];
  popular: ShelfGame[];
  recent: ShelfGame[];
  playableOffline: ShelfGame[];
} = { sources: [], own: [], popular: [], recent: [], playableOffline: [] };

export const isFullyLoaded = (games: GameList): games is Game[] => Array.isArray(games);
export const makerOf = (game: { maker?: string }): string => game.maker || 'Unknown maker';

export async function loadSources({ includesFolders }: { includesFolders: boolean }): Promise<void> {
  const sources = (await gameSources()).filter((source) => includesFolders || source.fixed);
  libraryGames.sources = await Promise.all(sources.map(async (source) => ({ source, ...(await readSource(source)) })));
  libraryGames.own = sortByTitle(libraryGames.sources.flatMap(({ games }) => (isFullyLoaded(games) ? games : [])));
}
