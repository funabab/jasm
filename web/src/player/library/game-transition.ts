import type { Game } from '../../emulator/games/game.ts';
import { screenshotToCanvas } from '../../emulator/player/player.ts';
import type { Player } from '../../emulator/player/player.ts';
import { localStore, writeItem } from '../../emulator/storage/web-storage.ts';
import { dissolve } from '../../shared/dither.ts';
import { sleep, transitionEnd } from '../../shared/elements.ts';
import { isRecord, isString } from '../../shared/guards.ts';
import { reducedMotion } from '../../shared/media-queries.ts';
import { gameUrl, LIBRARY_URL, requestedGame } from '../address.ts';
import * as gameView from '../game/game-view.ts';
import { findRequestedGame } from '../games/game-list.ts';
import { recentGames } from '../games/played-games.ts';
import { confirmAdultGame } from './adult-warning.ts';
import { putGameOnBoard, showPhoto, turnGlowOff } from './board-row.ts';
import { boards, coverOf } from './boards.ts';
import type { Board } from './boards.ts';
import { playButton, showCaption } from './caption.ts';
import { isFullyLoaded, libraryGames } from './library-games.ts';
import type { GameOrPending } from './library-games.ts';
import { loadGameAt, showArrivedGames, showListProblem } from './nearby-games.ts';
import { cancelPreviewTimers, closePreview, playingPreviewOf, setJustLeftGame, startPreviewSoon } from './preview.ts';
import { barElement, captionElement, libraryElement } from './shelf-layout.ts';
import { fillShelf, finishGliding, jumpTo } from './shelf-navigation.ts';
import { currentPlace, findOnShelf, gameAt, shelf } from './shelf-state.ts';
import type { ShelfPlace } from './shelf-state.ts';
import { forcedPreviewState } from './url-options.ts';

const FLIGHT_MS = 380;
const SURROUNDINGS_APPEAR_MS = 420;
const SURROUNDINGS_VANISH_MS = 260;
const PATIENCE_FOR_SCREENSHOT_MS = 300;

let hasOwnHistoryEntry = false;
let isEntering = false;
let isLeaving = false;

function transformOnto(board: Board, target: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>): string {
  const scale = Math.min(target.width / board.width, target.height / board.height);
  const left = target.left + target.width / 2 - (scale * board.width) / 2;
  const top = target.top + target.height / 2 - (scale * board.height) / 2;
  return `translate(${left}px,${top}px) scale(${scale})`;
}

async function flyTo(board: Board, transform: string) {
  board.el.classList.add('flying');
  void board.el.offsetWidth;
  board.el.style.transform = transform;
  await transitionEnd(board.el, reducedMotion.matches ? 0 : FLIGHT_MS);
  board.el.classList.remove('flying');
}

const surroundingsOf = (chosen: Board) => [
  barElement,
  captionElement,
  ...[...boards.values()].filter((board) => board !== chosen).map((board) => board.el),
];

function dissolveSurroundings(chosen: Board, isAppearing: boolean) {
  for (const el of surroundingsOf(chosen))
    dissolve(el, isAppearing, isAppearing ? SURROUNDINGS_APPEAR_MS : SURROUNDINGS_VANISH_MS);
}

function setLibraryBehindGame(isBehind: boolean) {
  libraryElement.classList.toggle('inside', isBehind);
  libraryElement.inert = isBehind;
}

async function waitForGameInFocus(): Promise<boolean> {
  const { target } = shelf;
  try {
    await loadGameAt(target);
  } catch (e) {
    showListProblem(e);
    return false;
  }
  showArrivedGames();
  return target === shelf.target && !shelf.isBehindGame;
}

async function putScreenshotOn(board: Board, player: Player): Promise<HTMLCanvasElement | undefined> {
  const screenshot = await Promise.race([player.request('screenshot'), sleep(PATIENCE_FOR_SCREENSHOT_MS)]);
  if (!screenshot) return undefined;
  const canvas = screenshotToCanvas(screenshot);
  canvas.className = 'shot';
  board.el.append(canvas);
  return canvas;
}

export async function enterGame({ hasHistoryEntry = false } = {}): Promise<void> {
  if (shelf.isBehindGame || isEntering) return;
  if (gameAt(shelf.target)?.pending && !(await waitForGameInFocus())) return;
  const chosen = gameAt(shelf.target);
  if (!chosen || chosen.pending || (chosen.adult && !(await confirmAdultGame(chosen)))) return;
  finishGliding();
  const board = boards.get(shelf.target);
  if (!board || board.game.pending) return;
  const { game } = board;
  isEntering = true;
  try {
    const player = playingPreviewOf(board);
    const screenshot = player ? await putScreenshotOn(board, player) : undefined;
    const poster = screenshot ?? board.photo ?? coverOf(game);
    closePreview();
    cancelPreviewTimers();
    board.el.classList.remove('slow');
    turnGlowOff();
    const glass = gameView.prepareGame(game, poster);
    shelf.isBehindGame = true;
    board.el.classList.add('chosen');
    dissolveSurroundings(board, false);
    void gameView.startGame(game, forcedPreviewState);
    await flyTo(board, transformOnto(board, glass));
    setLibraryBehindGame(true);
    if (!hasHistoryEntry) history.pushState({ play: game.id }, '', gameUrl(game));
    hasOwnHistoryEntry = true;
    gameView.revealGame();
  } finally {
    isEntering = false;
  }
}

export function showRequestedGame(game: Game): void {
  const board = boards.get(shelf.target);
  const glass = gameView.prepareGame(game, coverOf(game));
  shelf.isBehindGame = true;
  if (board) {
    board.el.classList.add('chosen');
    board.el.style.transform = transformOnto(board, glass);
  }
  setLibraryBehindGame(true);
  history.replaceState({ play: game.id }, '', gameUrl(game));
  void gameView.startGame(game, forcedPreviewState);
  gameView.revealGame();
}

export function replaceGame(old: Game, replacement: Game): HTMLCanvasElement {
  const isOld = (game: GameOrPending) => !game.pending && game.source.kind === 'catalog' && game.slug === old.slug;
  for (const games of new Set([
    libraryGames.popular,
    libraryGames.recent,
    ...shelf.sections.map((section) => section.games),
  ]))
    if (isFullyLoaded(games))
      games.forEach((game, i) => {
        if (isOld(game)) games[i] = replacement;
      });
  for (const board of boards.values())
    if (isOld(board.game)) {
      board.photo = null;
      board.photoCanvas.classList.remove('on');
      putGameOnBoard(board, replacement);
    }
  history.replaceState({ play: replacement.id }, '', gameUrl(replacement));
  showCaption();
  return coverOf(replacement);
}

export function followGlass(): void {
  const board = boards.get(shelf.target);
  if (shelf.isBehindGame && board) board.el.style.transform = transformOnto(board, gameView.glassRect());
}

async function returnToShelf(game: Game, place: ShelfPlace, glass: DOMRect, lastPicture: Blob | null) {
  libraryGames.recent = await recentGames();
  if (libraryGames.recent.length) writeItem(localStore, 'jasm.back', 1);
  shelf.isBehindGame = false;
  fillShelf(shelf.filter, place);
  cancelPreviewTimers();
  turnGlowOff();
  const board = boards.get(shelf.target);
  if (!board) return;
  setJustLeftGame(game.id);
  if (lastPicture && !game.adult) await showPhoto(board, lastPicture, { isImmediate: true, replacesPhoto: true });
  const placeOnShelf = board.el.style.transform;
  for (const el of surroundingsOf(board)) el.style.visibility = 'hidden';
  board.el.classList.add('chosen');
  board.el.style.transform = transformOnto(board, glass);
  setLibraryBehindGame(false);
  const gameViewIsHidden = gameView.hideGameView();
  dissolveSurroundings(board, true);
  await flyTo(board, placeOnShelf);
  board.el.classList.remove('chosen');
  await gameViewIsHidden;
  playButton.focus({ preventScroll: true });
  startPreviewSoon();
}

export async function leaveGame({ isAlreadyInHistory = false } = {}): Promise<void> {
  if (!gameView.isGameOpen() || isLeaving) return;
  isLeaving = true;
  try {
    await gameView.leaveFullScreen();
    const game = gameView.openGame();
    if (!game) return;
    const glass = gameView.glassRect();
    const place = currentPlace();
    const lastPicture = await gameView.closeGame().catch((e: unknown) => {
      console.warn(e);
      return null;
    });
    if (!isAlreadyInHistory) {
      if (hasOwnHistoryEntry) history.back();
      else history.replaceState(null, '', LIBRARY_URL);
    }
    hasOwnHistoryEntry = false;
    await returnToShelf(game, { ...place, id: game.id, nth: game.position }, glass, lastPicture);
  } finally {
    isLeaving = false;
  }
}

export async function followHistory(): Promise<void> {
  if (gameView.isGameOpen()) return leaveGame({ isAlreadyInHistory: true });
  const entry: unknown = history.state;
  const id = isRecord(entry) ? entry.play : undefined;
  if (!isString(id)) return;
  const index = findOnShelf({ id });
  if (index >= 0) jumpTo(index);
  else {
    const request = requestedGame();
    const game = request && (await findRequestedGame(request, libraryGames.own).catch(() => null));
    if (!game) return;
    fillShelf(null, { id: game.id, nth: game.position });
  }
  void enterGame({ hasHistoryEntry: true });
}
