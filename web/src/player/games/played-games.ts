import { jarCache } from '../../emulator/games/download-cache.ts';
import { isPlayedGame, toStoredGame } from '../../emulator/games/game.ts';
import type { Game, PlayedGame, StoredGame } from '../../emulator/games/game.ts';
import * as store from '../../emulator/storage/database.ts';
import { isAnything, isArrayBuffer } from '../../shared/guards.ts';
import { catalog } from './game-list.ts';

const TABLES_BY_GAME_ID = [
  ['saves', ''],
  ['kv', 'settings/'],
] as const;

const playedGames = async (): Promise<PlayedGame[]> =>
  (await store.getByPrefix('games', 'seen/', isPlayedGame).catch(() => [])).map(([, game]) => game);

export async function recentGames(): Promise<PlayedGame[]> {
  const isFileKnown = (game: PlayedGame) => game.source.kind !== 'catalog' || !!game.sum;
  return oncePerAddress((await playedGames()).filter(isFileKnown).sort((a, b) => b.last - a.last));
}

export async function downloadedGames(): Promise<(StoredGame | PlayedGame)[]> {
  const [entries, played] = await Promise.all([jarCache.list().catch(() => []), playedGames()]);
  const playedById = new Map(played.map((game) => [game.id, game]));
  const lastPlayed = (game: StoredGame) => playedById.get(game.id)?.last ?? 0;
  return oncePerAddress(
    entries
      .map(([id, entry]) => entry.of ?? playedById.get(id))
      .filter((game) => game !== undefined)
      .filter((game) => game.sum)
      .sort((a, b) => lastPlayed(b) - lastPlayed(a)),
  );
}

function oncePerAddress<G extends StoredGame>(games: G[]): G[] {
  const seenSlugs = new Set<string | undefined>();
  return games.filter((game) => {
    if (game.source.kind !== 'catalog') return true;
    const isFirst = !seenSlugs.has(game.slug);
    seenSlugs.add(game.slug);
    return isFirst;
  });
}

export async function adoptEarlierRecords(game: Game): Promise<void> {
  if (game.source.kind !== 'catalog' || (await store.getUnchecked('games', 'seen/' + game.id))) return;
  const earlier = (await playedGames()).find(
    (played) => played.source.kind === 'catalog' && played.sum === game.sum && played.id !== game.id,
  );
  if (!earlier) return;
  const isStillListed = await catalog.findBySlug(earlier.slug).then(
    (listed) => listed?.id === earlier.id,
    () => true,
  );
  if (!isStillListed) await moveRecords(earlier, game);
}

async function moveRecords(from: PlayedGame, to: Game) {
  for (const [table, prefix] of TABLES_BY_GAME_ID) {
    const value = await store.getUnchecked(table, prefix + from.id);
    if (value === undefined || (await store.getUnchecked(table, prefix + to.id)) !== undefined) continue;
    await store.put(table, prefix + to.id, value);
    await store.remove(table, prefix + from.id);
  }
  for (const [key, moment] of await store.getByPrefix('states', from.id + '/', isAnything)) {
    await store.put('states', to.id + key.slice(from.id.length), moment);
    await store.remove('states', key);
  }
  const existing = await store.get('games', 'seen/' + to.id, isPlayedGame);
  const latest = existing && existing.last > from.last ? existing : from;
  const secs = (existing?.secs ?? 0) + (from.secs ?? 0);
  await store.put('games', 'seen/' + to.id, { ...latest, ...toStoredGame(to), secs });
  await store.remove('games', 'seen/' + from.id);
  const jar = await store.get('jars', from.id, isArrayBuffer);
  if (jar && !(await store.getUnchecked('jars', to.id))) await jarCache.write(to.id, jar, true, toStoredGame(to));
  await jarCache.drop(from.id);
}
