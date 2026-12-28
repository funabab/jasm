import { sticksWithDiagonals } from '../../emulator/controls/controller-mapping.ts';
import { Gamepads } from '../../emulator/player/gamepads.ts';
import { setController } from '../../shared/button-marks.ts';
import { $, findElement } from '../../shared/dom.ts';
import * as gameView from '../game/game-view.ts';
import { handleDialogInput } from '../interface/dialog.ts';
import {
  directionOf,
  focus,
  followInputDevice,
  markControllerInUse,
  moveFocus,
  pressFocused,
} from '../../shared/focus-navigation.ts';
import type { Direction } from '../../shared/focus-navigation.ts';
import { settings } from '../settings.ts';
import { playButton, subtitleElement } from './caption.ts';
import { drawer } from './drawer.ts';
import { enterGame, leaveGame } from './game-transition.ts';
import { handleSearchInput, openSearchByController, searchDialog } from './search-panel.ts';
import { openLibrarySettings } from './settings-panel.ts';
import { barElement } from './shelf-layout.ts';
import { goTo, jumpToLetter, showAllGames } from './shelf-navigation.ts';
import { shelf } from './shelf-state.ts';

type Region = 'bar' | 'subtitle' | 'shelf';

followInputDevice((isController) => document.documentElement.classList.toggle('by-pad', isController));

export const gamepads = new Gamepads(handleInput, (gamepad) => {
  if (!setController(gamepad)) return;
  gameView.handleControllerChange();
  dispatchEvent(new Event('resize'));
});

export function applyStickSettings(): void {
  gamepads.deadZone = settings.dead;
  gamepads.hasDiagonals = sticksWithDiagonals(settings);
}

function handleInput(input: string, isDown: boolean, _gamepad: Gamepad, isRepeat = false) {
  if (isDown) markControllerInUse();
  if (handleDialogInput(input, isDown, isRepeat)) return;
  if (gameView.isGameOpen()) {
    const answer = gameView.handleControllerInput(input, isDown, gamepads.heldSince, isRepeat);
    if (answer === 'leave') void leaveGame();
    return;
  }
  if (!isDown) return;
  const direction = directionOf(input);
  if (searchDialog.open) handleSearchInput(input, direction, isRepeat);
  else if (drawer.open) handleDrawerInput(input, direction, isRepeat);
  else if (direction) moveInLibrary(direction);
  else if (!isRepeat) pressInLibrary(input);
}

function handleDrawerInput(input: string, direction: Direction | undefined, isRepeat: boolean) {
  if (direction) moveFocus(drawer, direction);
  else if (!isRepeat && input === 'b1') drawer.close();
  else if (!isRepeat && input === 'b0') pressFocused(drawer);
}

function focusedRegion(): Region {
  const focused = document.activeElement;
  if (barElement.contains(focused)) return 'bar';
  return subtitleElement.contains(focused) ? 'subtitle' : 'shelf';
}

function moveInLibrary(direction: Direction) {
  const region = focusedRegion();
  const subtitleButton = findElement('button', subtitleElement);
  if (direction === 'up') {
    if (region === 'bar') return;
    const barButton = findElement('nav [aria-current]', barElement) ?? $('.search', barElement);
    focus((region === 'shelf' && subtitleButton) || barButton);
  } else if (direction === 'down') focus((region === 'bar' && subtitleButton) || playButton);
  else if (region === 'bar') moveFocus(barElement, direction);
  else {
    if (region === 'subtitle') focus(playButton);
    goTo(shelf.target + (direction === 'left' ? -1 : 1));
  }
}

function pressInLibrary(input: string) {
  const isOnShelf = focusedRegion() === 'shelf';
  const focused = document.activeElement;
  if (input === 'b0') {
    if (isOnShelf) void enterGame();
    else if (focused instanceof HTMLElement) focused.click();
  } else if (input === 'b1') {
    if (!isOnShelf) focus(playButton);
    else if (shelf.filter) void showAllGames();
  } else if (input === 'b2') openLibrarySettings();
  else if (input === 'b3') openSearchByController();
  else if (input === 'b4') jumpToLetter(-1);
  else if (input === 'b5') jumpToLetter(1);
}
