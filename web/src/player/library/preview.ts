import type { ErrorKind } from '../../shared/errors.ts';
import { dissolve } from '../../shared/dither.ts';
import { isRecord, oneOf } from '../../shared/guards.ts';
import { readItem, writeItem, localStore } from '../../emulator/storage/web-storage.ts';
import { describeErrorBriefly } from '../error-messages.ts';
import { isGameOpen } from '../game/game-view.ts';
import { findGamePicture, startLivePreview } from '../games/live-preview.ts';
import type { LivePreview, PreviewState } from '../games/live-preview.ts';
import { isDialogOpen } from '../interface/dialog.ts';
import { placeBoards, showPhoto, turnGlowOff, updateGlow } from './board-row.ts';
import { boards, sizeBoard } from './boards.ts';
import type { Board } from './boards.ts';
import { announce, announceSubtitle, playButton, reloadPage, showCaption, showProblem } from './caption.ts';
import { layout } from './shelf-layout.ts';
import { shelf } from './shelf-state.ts';
import { allowsPreviews, forcedPreviewError, forcedPreviewState } from './url-options.ts';

type Timer = ReturnType<typeof setTimeout>;

const REST_BEFORE_PREVIEW_MS = 380;
const WAIT_BEFORE_PROGRESS_LINE_MS = 900;
const PREVIEW_APPEARS_MS = 480;
const DOWNLOAD_SHARE_OF_PROGRESS = 0.8;
const START_SHARE_OF_PROGRESS = 0.2;

const isPreviewState = oneOf<PreviewState>('fetching', 'starting', 'playing', 'still', 'failed');
const isLoading = (state: PreviewState | null) => state === 'fetching' || state === 'starting';

const preferences = { live: readItem(localStore, 'jasm.prefs', isRecord)?.live !== false };
const photoRequests = new Map<number, AbortController>();
let restTimer: Timer | undefined;
let progressLineTimer: Timer | undefined;
let preview: LivePreview | null = null;
let areFilesOnTheirWay = false;
let justLeftGameId: string | null = null;

export const isPreviewEnabled = (): boolean => preferences.live;
export function enablePreview(isEnabled: boolean): void {
  preferences.live = isEnabled;
  writeItem(localStore, 'jasm.prefs', preferences);
  stopPreview();
  startPreviewSoon();
}

export const setJustLeftGame = (id: string | null): void => {
  justLeftGameId = id;
};

export async function holdPreviewsDuring(files: Promise<void>): Promise<void> {
  areFilesOnTheirWay = true;
  try {
    await files;
  } finally {
    areFilesOnTheirWay = false;
  }
}

export const playingPreviewOf = (board: Board): LivePreview['player'] =>
  board.previewState === 'playing' ? (preview?.player ?? null) : null;

export function cancelPreviewTimers(): void {
  clearTimeout(restTimer);
  clearTimeout(progressLineTimer);
}

export function closePreview(): void {
  preview?.close();
  preview = null;
}

export function stopPreview(): void {
  cancelPreviewTimers();
  closePreview();
  for (const board of boards.values()) showPreviewState(board, null);
  turnGlowOff();
}

export function startPreviewSoon(): void {
  clearTimeout(restTimer);
  updateGlow();
  restTimer = setTimeout(() => {
    if (isDialogOpen() || areFilesOnTheirWay) {
      startPreviewSoon();
      return;
    }
    loadPhotosNear(shelf.target);
    startPreview();
  }, REST_BEFORE_PREVIEW_MS);
}

function loadPhotosNear(position: number) {
  const neighbours = (layout.isTall ? [1, -1, 2] : [1, -1, 2, -2, 3]).map((distance) => position + distance);
  for (const [requested, request] of photoRequests)
    if (requested !== position && !neighbours.includes(requested)) {
      request.abort();
      photoRequests.delete(requested);
    }
  void loadPhoto(position).then(() => {
    if (shelf.target === position && !shelf.isBehindGame) void neighbours.map(loadPhoto);
  });
}

async function loadPhoto(position: number) {
  const board = boards.get(position);
  if (!board || board.photo || board.game.pending || board.game.adult || photoRequests.has(position)) return;
  const request = new AbortController();
  photoRequests.set(position, request);
  const blob = await findGamePicture(board.game, request.signal).catch(() => null);
  if (blob && boards.get(position) === board) void showPhoto(board, blob);
  if (photoRequests.get(position) === request) photoRequests.delete(position);
}

function startPreview() {
  const board = boards.get(shelf.target);
  if (!board || preview || isGameOpen()) return;
  if (forcedPreviewState && forcedPreviewState !== 'playing') {
    showPreviewState(board, isPreviewState(forcedPreviewState) ? forcedPreviewState : null, 0.55, forcedPreviewError);
    return;
  }
  const { game } = board;
  if (!preferences.live || !allowsPreviews || game.pending || game.adult || game.id === justLeftGameId) return;
  preview = startLivePreview(game, board.previewHolder, (state, progress, errorKind) => {
    if (boards.get(shelf.target) !== board) return;
    if (state === 'playing' && preview?.player) {
      sizeBoard(board, preview.player.shownSize);
      placeBoards();
    }
    showPreviewState(board, state, progress, errorKind);
  });
}

function showPreviewState(board: Board, state: PreviewState | null, progress = 0, errorKind?: ErrorKind) {
  const previous = board.previewState;
  const isPlaying = state === 'playing';
  board.previewState = state;
  if (isPlaying !== (previous === 'playing')) {
    board.el.classList.toggle('live', isPlaying);
    dissolve(board.previewHolder, isPlaying, isPlaying ? PREVIEW_APPEARS_MS : 0);
  }
  if (!isLoading(state)) board.el.classList.remove('slow');
  if (board.position !== shelf.target) return;

  if (!isLoading(state)) clearTimeout(progressLineTimer);
  else if (!isLoading(previous)) {
    clearTimeout(progressLineTimer);
    progressLineTimer = setTimeout(
      () => board.el.classList.add('slow'),
      forcedPreviewState ? 0 : WAIT_BEFORE_PROGRESS_LINE_MS,
    );
  }
  const overallProgress =
    state === 'fetching'
      ? progress * DOWNLOAD_SHARE_OF_PROGRESS
      : DOWNLOAD_SHARE_OF_PROGRESS + progress * START_SHARE_OF_PROGRESS;
  board.progressLine.style.setProperty('--part', String(overallProgress));
  board.el.classList.toggle('cut', state === 'failed');
  if (state === previous) return;
  if (isPlaying) {
    updateGlow();
    announce(`${board.game.title} is shown playing, without sound. Press Play to start it from the beginning.`);
  }
  if (state === 'failed') {
    turnGlowOff();
    showPreviewProblem(errorKind);
    announceSubtitle();
  }
}

function showPreviewProblem(errorKind: ErrorKind | undefined) {
  const [text, help] = describeErrorBriefly(errorKind);
  if (help === 'reload') showProblem(text, reloadPage('Load again'));
  else showProblem(text, help ? { label: 'Try again', apply: retryPreview } : undefined);
}

function retryPreview() {
  showCaption();
  stopPreview();
  startPreviewSoon();
  playButton.focus();
}
