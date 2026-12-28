import { pageTitle } from '../../build/game-page.ts';
import { parseSize } from '../../emulator/discovery/phone-screen-sizes.ts';
import type { Game } from '../../emulator/games/game.ts';
import { $ } from '../../shared/dom.ts';
import { dissolve } from '../../shared/dither.ts';
import { loadGameSettings } from '../settings.ts';
import { ignoreHeldButtons } from './controller-keys.ts';
import { keepDisplayOn } from '../../shared/display-lock.ts';
import { focusGame, glass, holder, keypad, root, sill } from './game-elements.ts';
import { layOutGameView, leaveFullScreen } from './game-layout.ts';
import { DEFAULT_SCREEN, runningPlayer, state } from './game-state.ts';
import type { Poster } from './game-state.ts';
import { unlightAllKeys } from './key-presses.ts';
import { drawPoster, holdUntilRevealed, markRevealed, showCover } from './loading-cover.ts';
import { recordPlay, saveLastPlace } from './saved-moments.ts';
import { togglePanel } from './settings-panel.ts';
import { hideNotice, labelSoftKeys } from './sill.ts';
import { textEntry } from './text-entry-mode.ts';
import { showToolbarForNow } from './toolbar.ts';

export const LIBRARY_TITLE = 'Play J2ME games in your browser · JASM';

export const glassRect = (): DOMRect => glass.getBoundingClientRect();

export function prepareGame(game: Game, poster: Poster, { isShownAlready = false } = {}): DOMRect {
  state.game = game;
  state.isOpen = true;
  state.isControllerUsed = false;
  state.languages = [];
  state.uprightTurn = game.turn ?? '';
  state.listedScreen = parseSize(game.screen || '') ?? DEFAULT_SCREEN;
  ignoreHeldButtons();
  holdUntilRevealed();
  root.hidden = false;
  if (!isShownAlready) root.classList.remove('shown');
  $('#game-title').textContent = game.title;
  document.title = game.source.kind === 'catalog' ? pageTitle(game) : `${game.title} · JASM`;
  drawPoster(poster);
  holder.replaceChildren();
  labelSoftKeys([]);
  showCover('fetching');
  root.classList.remove('held');
  layOutGameView();
  return glassRect();
}

export function revealGame(): void {
  root.classList.remove('leaving');
  root.classList.add('shown');
  dissolve(root, true, 0);
  for (const el of [sill, keypad]) if (getComputedStyle(el).visibility === 'visible') dissolve(el, true, 420);
  focusGame();
  showToolbarForNow();
  markRevealed();
}

export async function closeGame(): Promise<Blob | null> {
  if (!state.isOpen) return null;
  state.isOpen = false;
  state.visit++;
  togglePanel(false);
  textEntry.reset();
  let lastPicture: Blob | null = null;
  if (runningPlayer()) {
    lastPicture = await recordPlay();
    await saveLastPlace();
  }
  await leaveFullScreen();
  if (lastPicture && state.player) await showLastPicture(lastPicture).catch(() => {});
  keepDisplayOn(false);
  await state.player?.close();
  state.player = null;
  unlightAllKeys();
  return lastPicture;
}

async function showLastPicture(picture: Blob) {
  const bitmap = await createImageBitmap(picture);
  drawPoster(bitmap);
  bitmap.close();
  showCover('leaving');
}

export async function hideGameView(): Promise<void> {
  root.classList.add('leaving');
  root.classList.remove('shown');
  await dissolve(root, false, 380);
  if (state.isOpen) return;
  root.classList.remove('leaving');
  root.hidden = true;
  state.game = null;
  state.jar = null;
  holder.replaceChildren();
  hideNotice();
  document.title = LIBRARY_TITLE;
  await loadGameSettings(null);
  state.library?.applyStickSettings();
}
