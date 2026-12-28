import { $$ } from '../../shared/dom.ts';
import { targetOf } from '../../shared/elements.ts';
import type { Direction } from '../../shared/focus-navigation.ts';
import { settings } from '../settings.ts';
import { releaseControllerKeys } from './controller-keys.ts';
import { toolbar } from './game-elements.ts';
import { toggleFullScreen } from './game-layout.ts';
import { isPanelOpen, state } from './game-state.ts';
import { pressKey, unlightAllKeys } from './key-presses.ts';
import { returnToLatestMoment, saveMomentAndTell } from './moment-actions.ts';
import { moveThroughMenu } from './panel-navigation.ts';
import { togglePanel } from './settings-panel.ts';
import { textEntry } from './text-entry-mode.ts';
import { showToolbarForNow } from './toolbar.ts';

const ARROWS: Record<string, Direction> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
const BUTTON_SHORTCUTS: Record<string, string> = { KeyP: '#pause', KeyM: '#loud', KeyK: '#keyset' };

export function handleKeyDown(e: KeyboardEvent): boolean {
  if (!state.isOpen) return true;
  const target = targetOf(e);
  if (e.code === 'Escape') {
    e.preventDefault();
    togglePanel();
    showToolbarForNow();
    return true;
  }
  if (e.code === 'Tab') {
    showToolbarForNow();
    const isFromGame =
      !toolbar.contains(target ?? null) && !isPanelOpen() && !target?.closest('.wait, .sill-mark, .ps');
    if (isFromGame) {
      e.preventDefault();
      focusToolbar(e.shiftKey ? 'last' : 'first');
    }
    return true;
  }
  if (e.metaKey || e.altKey || (e.ctrlKey && e.code !== 'ControlLeft')) return true;
  if (isPanelOpen()) {
    const direction = ARROWS[e.code];
    if (!direction || target?.closest('input, select, [role=slider]')) return true;
    e.preventDefault();
    moveThroughMenu(direction);
    return true;
  }
  if (target?.closest('input')) return true;
  const pressesButton = e.code === 'Enter' || e.code === 'Space';
  if (pressesButton && target?.closest('.bar button, .wait button, .sill-mark button')) return true;
  if (typeIntoGame(e)) return true;
  const key = settings.keyboard[e.code];
  if (key) {
    e.preventDefault();
    if (!e.repeat) pressKey(key, e.code, true);
    return true;
  }
  runShortcut(e);
  return true;
}

function focusToolbar(end: 'first' | 'last') {
  const buttons = $$('button', toolbar).filter((button) => !button.hidden && button.getClientRects().length);
  buttons.at(end === 'first' ? 0 : -1)?.focus();
}

function typeIntoGame(e: KeyboardEvent): boolean {
  const { player } = state;
  const isCharacter = e.key.length === 1 || e.key === 'Backspace';
  if (!player?.info.isTyping || !isCharacter) return textEntry.handleKey(e);
  e.preventDefault();
  player.typeCharacter(e.key === 'Backspace' ? '\b' : e.key);
  return true;
}

function runShortcut({ code, repeat }: KeyboardEvent) {
  const button = BUTTON_SHORTCUTS[code];
  if (button) document.querySelector<HTMLElement>(button)?.click();
  if (code === 'KeyF') void toggleFullScreen();
  if (repeat) return;
  if (code === 'KeyT' && !textEntry.button.hidden) textEntry.toggle(true, { byVisitor: true });
  if (code === 'KeyB') void saveMomentAndTell();
  if (code === 'KeyL') void returnToLatestMoment();
}

export function handleKeyUp(e: KeyboardEvent): void {
  const key = settings.keyboard[e.code];
  if (key) pressKey(key, e.code, false);
}

export function handleBlur(): void {
  releaseControllerKeys();
  unlightAllKeys();
}
