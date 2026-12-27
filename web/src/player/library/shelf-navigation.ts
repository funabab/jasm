import type { Game, Source } from '../../emulator/games/game.ts';
import { reducedMotion } from '../../shared/media-queries.ts';
import { catalog, sortByTitle } from '../games/game-list.ts';
import { placeBoards } from './board-row.ts';
import { removeBoards } from './boards.ts';
import { showCaption } from './caption.ts';
import { isFullyLoaded, libraryGames } from './library-games.ts';
import { loadNearbyGames, showListProblem } from './nearby-games.ts';
import { setJustLeftGame, startPreviewSoon, stopPreview } from './preview.ts';
import { moveOnMap, setMapSections, setUpShelfMap } from './shelf-map.ts';
import {
  ALL_GAMES,
  arrangeShelf,
  currentPlace,
  gameAt,
  isRing,
  sectionAt,
  shelf,
  toShelfIndex,
} from './shelf-state.ts';
import type { ShelfFilter, ShelfPlace } from './shelf-state.ts';

const GLIDE_TICK_MS = 40;
const GLIDE_SHARE_PER_TICK = 0.42;
const LONGEST_GLIDE = 5;
const GAMES_SEEN_AT_THE_END = 3;

let glideTimer: ReturnType<typeof setTimeout> | undefined;
setUpShelfMap({ jumpTo, leaveFilter: () => void showAllGames() });

export function showTarget(): void {
  showCaption();
  moveOnMap(toShelfIndex(shelf.target));
}

export function fillShelf(filter: ShelfFilter | null = null, place: ShelfPlace = {}): void {
  arrangeShelf(filter, place);
  stopPreview();
  removeBoards(() => true);
  setMapSections(shelf.sections, filter?.name);
  showTarget();
  placeBoards();
  loadNearbyGames();
  startPreviewSoon();
}

export async function showAllGames(
  game: Partial<Pick<Game, 'id' | 'position' | 'source' | 'slug'>> | null = gameAt(shelf.target),
): Promise<void> {
  const isListed = game?.source?.kind === 'catalog';
  const listed = isListed && game.position === undefined ? await catalog.findBySlug(game.slug).catch(() => null) : null;
  fillShelf(null, { id: game?.id, nth: game?.position ?? listed?.position, section: ALL_GAMES });
}

export async function showGamesByMaker(maker = '', place?: ShelfPlace): Promise<void> {
  try {
    const games = await catalog.byMaker(maker);
    const ownGames = libraryGames.own.filter((game) => (game.maker ?? '') === maker);
    fillShelf({ isMaker: true, name: maker || 'Unknown maker', games, ownGames }, place);
  } catch (e) {
    showListProblem(e);
  }
}

export function showSource(source: Source, place?: ShelfPlace): void {
  if (source.kind === 'catalog') {
    void showAllGames({ position: 0 });
    return;
  }
  const games = libraryGames.sources.find((loaded) => loaded.source.id === source.id)?.games ?? [];
  fillShelf({ name: source.name, games: sortByTitle(isFullyLoaded(games) ? [...games] : []) }, place);
}

export function showListedGame(nth: number): void {
  const section = !shelf.filter && shelf.sections.find(({ games }) => games === catalog);
  if (section) jumpTo(section.from + nth);
  else fillShelf(null, { nth, section: ALL_GAMES });
}

export const refillShelf = (): void => fillShelf(null, currentPlace());

function glide() {
  glideTimer = undefined;
  const distance = shelf.target - shelf.camera;
  const isThere = reducedMotion.matches || Math.abs(distance) < 0.05;
  shelf.camera = isThere ? shelf.target : shelf.camera + distance * GLIDE_SHARE_PER_TICK;
  placeBoards();
  if (isThere) startPreviewSoon();
  else glideTimer = setTimeout(glide, GLIDE_TICK_MS);
}

export function startGliding(): void {
  glideTimer ??= setTimeout(glide, 0);
}

export function finishGliding(): void {
  if (shelf.camera === shelf.target) return;
  clearTimeout(glideTimer);
  glideTimer = undefined;
  shelf.camera = shelf.target;
  placeBoards();
}

export function goTo(position: number): void {
  const target = isRing() ? position : Math.max(0, Math.min(shelf.gameCount - 1, position));
  if (target === shelf.target) return;
  const distance = target - shelf.camera;
  if (Math.abs(distance) > LONGEST_GLIDE) {
    shelf.camera = target - Math.sign(distance) * GAMES_SEEN_AT_THE_END;
    removeBoards((shown) => Math.abs(shown - shelf.camera) > GAMES_SEEN_AT_THE_END);
  }
  shelf.target = target;
  setJustLeftGame(null);
  stopPreview();
  showTarget();
  loadNearbyGames();
  startGliding();
}

export function jumpTo(index: number): void {
  const { target, gameCount } = shelf;
  const startOfTurn = target - toShelfIndex(target);
  const nearest = [index, index - gameCount, index + gameCount]
    .map((candidate) => candidate + startOfTurn)
    .reduce((a, b) => (Math.abs(b - target) < Math.abs(a - target) ? b : a));
  goTo(isRing() ? nearest : index);
}

export function jumpToLetter(direction: 1 | -1): void {
  const section = sectionAt();
  if (!section) return;
  const index = toShelfIndex(shelf.target);
  const marks = section.hasLetters ? section.marks : [];
  const current = marks.findLastIndex((mark) => mark.index <= index);
  const isAtStartOfLetter = marks[current]?.index === index;
  const step = direction > 0 ? 1 : isAtStartOfLetter ? -1 : 0;
  const { sections } = shelf;
  const neighbour = sections[(sections.indexOf(section) + direction + sections.length) % sections.length];
  const destination = marks[current + step]?.index ?? neighbour?.from;
  if (destination !== undefined) jumpTo(destination);
}
