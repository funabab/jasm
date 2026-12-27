import { findElement } from '../../shared/dom.ts';
import { focus, focusableIn, moveFocus } from '../interface/focus-navigation.ts';
import type { Direction } from '../interface/focus-navigation.ts';
import { cover, settingsPanel, toolbar } from './game-elements.ts';
import { isPanelOpen } from './game-state.ts';
import { focusOpenTab } from './settings-panel.ts';

function isUncovered(button: HTMLElement): boolean {
  const { left, right, top, bottom } = button.getBoundingClientRect();
  return button.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2));
}

export function moveThroughMenu(direction: Direction): void {
  if (!isPanelOpen()) {
    moveFocus(cover, direction);
    return;
  }
  const isInToolbar = toolbar.contains(document.activeElement);
  if (isInToolbar && direction === 'down') {
    focusOpenTab();
    return;
  }
  if (!isInToolbar && (moveFocus(settingsPanel, direction) || direction !== 'up')) return;
  const buttons = focusableIn(toolbar).filter(isUncovered);
  if (toolbar.contains(document.activeElement)) moveFocus(toolbar, direction, buttons);
  else focus(buttons.find((button) => button.id === 'tune') ?? buttons.at(-1));
}

export function closeOpenList(): boolean {
  const openList = findElement('.chooser-now[aria-expanded=true]', settingsPanel);
  openList?.click();
  return !!openList;
}
