import type { PhoneKey } from '../../emulator/player/keys.ts';
import { $$ } from '../../shared/dom.ts';
import { coarsePointer } from '../../shared/media-queries.ts';
import { settings } from '../settings.ts';
import { keypad, root } from './game-elements.ts';
import { state } from './game-state.ts';

const KEYPAD_LIT_MS = 2500;
let keypadTimer: ReturnType<typeof setTimeout> | undefined;
let gameVibratesUntil = 0;

export function vibrateForGame(ms: number): void {
  if (coarsePointer.matches && navigator.vibrate?.(ms)) gameVibratesUntil = performance.now() + ms;
}

export function vibrateForKey(): void {
  if (settings.tick && coarsePointer.matches && performance.now() > gameVibratesUntil)
    navigator.vibrate?.(settings.tick);
}

export function lightKey(key: PhoneKey, isDown: boolean): void {
  for (const button of $$(`[data-key="${key}"]`, root)) button.classList.toggle('on', isDown);
}

export function unlightAllKeys(): void {
  for (const button of $$('.on', root)) button.classList.remove('on');
}

export function pressKey(key: PhoneKey, source: string, isDown: boolean): void {
  lightKey(key, isDown);
  state.player?.press(key, source, isDown);
}

export function pressShownKey(key: PhoneKey, source: string, isDown: boolean): void {
  if (isDown) vibrateForKey();
  pressKey(key, source, isDown);
  if (!isDown || key === 'softl' || key === 'softr') return;
  keypad.classList.add('used');
  clearTimeout(keypadTimer);
  keypadTimer = setTimeout(() => keypad.classList.remove('used'), KEYPAD_LIT_MS);
}
