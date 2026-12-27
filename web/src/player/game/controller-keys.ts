import type { PhoneKey } from '../../emulator/player/keys.ts';
import { settings } from '../settings.ts';
import { phoneKeysFor } from './controller-assignments.ts';
import { state } from './game-state.ts';
import { lightKey, pressKey } from './key-presses.ts';

let pressedKeys = new Set<PhoneKey>();
let ignoredUntil = 0;

export function ignoreHeldButtons(): void {
  ignoredUntil = performance.now();
}

export function releaseControllerKeys(): void {
  for (const key of pressedKeys) lightKey(key, false);
  pressedKeys = new Set();
  ignoreHeldButtons();
  state.player?.keyPresser.releaseAll();
}

export function pressHeldButtons(heldSince: ReadonlyMap<string, number>): void {
  const inputs = [...heldSince].filter(([input, since]) => since >= ignoredUntil && settings.pad[input]);
  const keys = phoneKeysFor(inputs.map(([input]) => input));
  const previousKeys = pressedKeys;
  pressedKeys = keys;
  for (const key of previousKeys) if (!keys.has(key)) pressKey(key, 'pad', false);
  for (const key of keys) if (!previousKeys.has(key)) pressKey(key, 'pad', true);
}
