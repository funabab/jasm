import { controllerId } from '../../shared/button-marks.ts';
import { findElement } from '../../shared/dom.ts';
import { coarsePointer } from '../../shared/media-queries.ts';
import { focus, pressFocused, directionOf } from '../../shared/focus-navigation.ts';
import { settings } from '../settings.ts';
import { isUnusualAxis, noteUnusualAxis } from './controller-assignments.ts';
import { ignoreHeldButtons, pressHeldButtons, releaseControllerKeys } from './controller-keys.ts';
import { formLetters } from './form-letters.ts';
import { cover, root, settingsPanel } from './game-elements.ts';
import { layOutGameView } from './game-layout.ts';
import { isPanelOpen, isTabOpen, state } from './game-state.ts';
import { saveMomentAndTell } from './moment-actions.ts';
import { closeOpenList, moveThroughMenu } from './panel-navigation.ts';
import { drawPanel, drawPanelIfOpen, showNeighbourTab, togglePanel } from './settings-panel.ts';
import { showPressedOnDrawing } from './settings/controller-card.ts';
import { isShowingController } from './settings/controls-page.ts';
import { textEntry } from './text-entry-mode.ts';
import { isComparing, moveDivider } from './upscaler-comparison.ts';

const MENU_INPUTS = /^(b[0145]|b1[2-5]|l-.*)$/;

const isMenuOpen = () => isPanelOpen() || !!findElement('.wait:not(.gone) button', root);

function opensPanel(input: string, heldSince: ReadonlyMap<string, number>): boolean {
  if (input === 'b16') return true;
  const assignments = settings.pad;
  if (assignments[input] === 'pause') return !(isMenuOpen() && MENU_INPUTS.test(input));
  return heldSince.has('b8') && heldSince.has('b9') && !Object.values(assignments).includes('pause');
}

export function handleControllerInput(
  input: string,
  isDown: boolean,
  heldSince: ReadonlyMap<string, number>,
  isRepeated = false,
): 'leave' | void {
  if (!state.isOpen) return;
  noteUnusualAxis(input);
  if (isDown && !isRepeated && opensPanel(input, heldSince)) {
    togglePanel();
    return;
  }
  if (isMenuOpen()) {
    ignoreHeldButtons();
    if (isPanelOpen()) showPressedOnDrawing(heldSince.keys());
    if (isDown) return controlMenu(input, isRepeated);
    return;
  }
  if (textEntry.handleControllerInput(input, isDown, isRepeated)) {
    releaseControllerKeys();
    return;
  }
  if (formLetters.handleInput(input, isDown, isRepeated) || isRepeated) return;
  if (isDown && !state.isControllerUsed && coarsePointer.matches) {
    state.isControllerUsed = true;
    layOutGameView();
  }
  if (isDown && settings.pad[input] === 'keep') void saveMomentAndTell();
  else if (state.player) pressHeldButtons(heldSince);
}

function controlMenu(input: string, isRepeated: boolean): 'leave' | void {
  const direction = directionOf(input);
  if (direction) {
    moveThroughMenu(direction);
    return;
  }
  if ((input === 'r-left' || input === 'r-right') && isComparing() && isPanelOpen()) {
    moveDivider(input === 'r-left' ? 'left' : 'right');
    return;
  }
  if (isRepeated) return;
  if (!isPanelOpen()) {
    if (input === 'b1') return 'leave';
    if (input === 'b0') pressFocused(cover);
    return;
  }
  if (input === 'b1' && !closeOpenList()) togglePanel(false);
  if (input === 'b0') pressFocused(root);
  if (input === 'b4') showNeighbourTab(-1);
  if (input === 'b5') showNeighbourTab(1);
  if (isTabOpen('Controls') && !MENU_INPUTS.test(input)) focusAssignment(input);
}

function focusAssignment(input: string) {
  const row = (id: string) => findElement(`[data-f="pad${id}"]`, settingsPanel);
  if (!row(input) && isUnusualAxis(input) && isShowingController()) drawPanel();
  focus(row(input.startsWith('r-') ? 'r' : input));
}

export function handleControllerChange(): void {
  if (!controllerId()) {
    state.isControllerUsed = false;
    releaseControllerKeys();
  }
  if (!state.isOpen) return;
  layOutGameView();
  drawPanelIfOpen('Controls');
}
