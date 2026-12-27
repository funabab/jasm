import { isOutdatedCatalog } from '../../emulator/games/catalog.ts';
import { errorKind } from '../../shared/errors.ts';
import { catalog } from '../games/game-list.ts';
import { placeBoards, putGameOnBoard } from './board-row.ts';
import { boards } from './boards.ts';
import { reloadPage, showCaption, showListIsLoading, showProblem } from './caption.ts';
import { isFullyLoaded } from './library-games.ts';
import { startPreviewSoon } from './preview.ts';
import { gameAt, sectionAt, shelf, toShelfIndex } from './shelf-state.ts';

const PAUSE_BEFORE_LOADING_MS = 60;
const PATIENCE_BEFORE_NOTICE_MS = 1500;
const DISTANCE_TO_NEXT_PAGE = 30;
const NEAREST_DISTANCES = [0, -1, 1, 2, -2, 3, -3];

let loadTimer: ReturnType<typeof setTimeout> | undefined;

export function loadNearbyGames(): void {
  clearTimeout(loadTimer);
  loadTimer = setTimeout(() => void loadGamesAroundTarget(), PAUSE_BEFORE_LOADING_MS);
}

export async function loadGameAt(position: number): Promise<void> {
  const section = sectionAt(position);
  if (!section || isFullyLoaded(section.games)) return;
  await section.games.load?.(toShelfIndex(position) - section.from);
}

async function loadGamesAroundTarget() {
  const section = sectionAt();
  if (!section) return;
  const far = section.games === catalog ? DISTANCE_TO_NEXT_PAGE : 4;
  const requests = [...NEAREST_DISTANCES, -far, far].map((distance) => {
    const position = shelf.target + distance;
    return loadGameAt(position).then(showArrivedGames, (e: unknown) => {
      if (position === shelf.target && gameAt(position)?.pending) showListProblem(e);
    });
  });
  const patience = setTimeout(() => {
    const game = gameAt(shelf.target);
    if (game?.pending && !game.title) showListIsLoading();
  }, PATIENCE_BEFORE_NOTICE_MS);
  await Promise.all(requests);
  clearTimeout(patience);
}

export function showArrivedGames(): void {
  let hasNewGames = false;
  for (const board of boards.values()) {
    const game = board.game.pending && gameAt(board.position);
    if (!game || game.pending) continue;
    hasNewGames = true;
    putGameOnBoard(board, game);
    if (board.position === shelf.target) {
      showCaption();
      startPreviewSoon();
    }
  }
  if (hasNewGames) placeBoards();
}

export function showListProblem(error: unknown): void {
  if (isOutdatedCatalog(error)) {
    showProblem('There is a newer list of games.', reloadPage('Load it'));
    return;
  }
  const isOffline = errorKind(error) === 'offline' || !navigator.onLine;
  showProblem(isOffline ? 'No connection.' : 'The list of games could not be loaded.', {
    label: 'Try again',
    apply() {
      showCaption();
      loadNearbyGames();
      startPreviewSoon();
    },
  });
}
