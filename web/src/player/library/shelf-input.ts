import { targetOf } from '../../shared/elements.ts';
import * as gameView from '../game/game-view.ts';
import { placeBoards } from './board-row.ts';
import { boardOf } from './boards.ts';
import { nextButton, onMakerChosen, playButton, previousButton } from './caption.ts';
import { drawer } from './drawer.ts';
import { enterGame, leaveGame } from './game-transition.ts';
import { loadNearbyGames } from './nearby-games.ts';
import { stopPreview } from './preview.ts';
import { openSearch, searchDialog } from './search-panel.ts';
import { layout, libraryElement } from './shelf-layout.ts';
import {
  goTo,
  jumpTo,
  jumpToLetter,
  showAllGames,
  showGamesByMaker,
  showTarget,
  startGliding,
} from './shelf-navigation.ts';
import { gameAt, isRing, sectionAt, shelf } from './shelf-state.ts';

interface Press {
  startX: number;
  startCamera: number;
  lastX: number;
  lastTime: number;
  velocity: number;
  isDragging: boolean;
}

const DRAG_THRESHOLD_PX = 7;
const PULL_BEYOND_ENDS = 0.3;
const FLING_MS = 150;
const LONGEST_FLING = 3;
const WHEEL_STEP_PX = 60;
const WHEEL_LINE_PX = 30;
const WHEEL_PAUSE_MS = 250;

let press: Press | null = null;
let wasDragged = false;
let wheelDistance = 0;
let lastWheelTime = 0;

const step = (direction: 1 | -1) => goTo(shelf.target + direction);

const SHELF_KEYS: Record<string, () => void> = {
  ArrowLeft: () => step(-1),
  ArrowRight: () => step(1),
  PageUp: () => jumpToLetter(-1),
  PageDown: () => jumpToLetter(1),
  Home: () => jumpTo(sectionAt()?.from ?? 0),
  '/': () => openSearch(),
};

function actionOfKey({ key, target }: KeyboardEvent): (() => void) | undefined {
  if (Object.hasOwn(SHELF_KEYS, key)) return SHELF_KEYS[key];
  if (key === 'Escape' && shelf.filter) return () => void showAllGames();
  if (key === 'Enter' && (target === document.body || target === libraryElement)) return () => void enterGame();
  if (/^[\p{L}\p{N}]$/u.test(key)) return () => openSearch(key);
  return undefined;
}

function handleKeyDown(e: KeyboardEvent) {
  if (gameView.isGameOpen()) {
    if (!gameView.handleKeyDown(e) && e.key === 'Escape') {
      e.preventDefault();
      void leaveGame();
    }
    return;
  }
  const isForSomethingElse =
    drawer.open ||
    searchDialog.open ||
    targetOf(e)?.closest('input, textarea, select') ||
    e.metaKey ||
    e.ctrlKey ||
    e.altKey;
  const action = isForSomethingElse ? undefined : actionOfKey(e);
  if (!action) return;
  e.preventDefault();
  action();
}

function startPress(e: PointerEvent) {
  wasDragged = false;
  if (e.button || shelf.isBehindGame || targetOf(e)?.closest('button, a, .way')) return;
  press = {
    startX: e.clientX,
    startCamera: shelf.camera,
    lastX: e.clientX,
    lastTime: performance.now(),
    velocity: 0,
    isDragging: false,
  };
  shelf.isHeld = true;
}

function movePress(e: PointerEvent) {
  if (!press) return;
  if (!press.isDragging) {
    if (Math.abs(e.clientX - press.startX) < DRAG_THRESHOLD_PX) return;
    press.isDragging = wasDragged = true;
    stopPreview();
  }
  const now = performance.now();
  press.velocity = (e.clientX - press.lastX) / Math.max(1, now - press.lastTime);
  press.lastX = e.clientX;
  press.lastTime = now;
  const camera = press.startCamera - (e.clientX - press.startX) / layout.distanceToNextGame;
  const lastPosition = shelf.gameCount - 1;
  shelf.camera = isRing() ? camera : Math.max(-PULL_BEYOND_ENDS, Math.min(lastPosition + PULL_BEYOND_ENDS, camera));
  const nearest = Math.round(shelf.camera);
  if (nearest !== shelf.target && (isRing() || (gameAt(nearest) && nearest >= 0 && nearest <= lastPosition))) {
    shelf.target = nearest;
    showTarget();
    loadNearbyGames();
  }
  placeBoards();
}

function endPress() {
  if (!press) return;
  const { isDragging, velocity } = press;
  press = null;
  shelf.isHeld = false;
  if (!isDragging) return;
  const fling = (velocity * FLING_MS) / layout.distanceToNextGame;
  const destination = Math.round(shelf.camera - Math.max(-LONGEST_FLING, Math.min(LONGEST_FLING, fling)));
  if (destination === shelf.target) startGliding();
  else goTo(destination);
  setTimeout(() => {
    wasDragged = false;
  });
}

function chooseBoard(e: MouseEvent) {
  const board = boardOf(targetOf(e));
  if (!board || wasDragged) return;
  if (board.position === shelf.target) void enterGame();
  else goTo(board.position);
}

function turnWheel(e: WheelEvent) {
  if (shelf.isBehindGame) return;
  const distance = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
  const now = performance.now();
  if (now - lastWheelTime > WHEEL_PAUSE_MS) wheelDistance = 0;
  wheelDistance += e.deltaMode ? distance * WHEEL_LINE_PX : distance;
  lastWheelTime = now;
  if (Math.abs(wheelDistance) < WHEEL_STEP_PX) return;
  const direction = Math.sign(wheelDistance);
  goTo(shelf.target + direction);
  const surplus = Math.min(WHEEL_STEP_PX - 1, Math.abs(wheelDistance) - WHEEL_STEP_PX);
  wheelDistance = direction * surplus * 0.5;
}

export function listenForShelfInput(): void {
  addEventListener('keydown', handleKeyDown);
  addEventListener('keyup', (e) => {
    if (gameView.isGameOpen()) gameView.handleKeyUp(e);
  });
  addEventListener('blur', () => gameView.handleBlur());
  libraryElement.addEventListener('click', chooseBoard);
  libraryElement.addEventListener('pointerdown', startPress);
  addEventListener('pointermove', movePress);
  addEventListener('pointerup', endPress);
  addEventListener('pointercancel', endPress);
  libraryElement.addEventListener('wheel', turnWheel, { passive: true });
  previousButton.onclick = () => step(-1);
  nextButton.onclick = () => step(1);
  playButton.onclick = () => void enterGame();
  onMakerChosen((maker, game) => void showGamesByMaker(maker, game));
}
