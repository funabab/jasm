import { isPhoneKey } from '../player/keys.ts';
import type { ControllerAction, PhoneKey } from '../player/keys.ts';
import type { Diagonals } from './touch-keys.ts';

export interface ControllerMapping {
  pad: Readonly<Record<string, ControllerAction>>;
  diagonals: Diagonals;
}

export const DIRECTION_GROUPS = {
  d: ['b12', 'b13', 'b14', 'b15'],
  l: ['l-up', 'l-down', 'l-left', 'l-right'],
  r: ['r-up', 'r-down', 'r-left', 'r-right'],
};
export const GROUP_KEYS: Record<'arrows' | 'digits', PhoneKey[]> = {
  arrows: ['up', 'down', 'left', 'right'],
  digits: ['2', '8', '4', '6'],
};
export const CORNER_OF_DIGIT: Partial<Record<ControllerAction, string>> = {
  1: 'up-left',
  3: 'up-right',
  7: 'down-left',
  9: 'down-right',
};
const digitInCorner = (corner: string) =>
  Object.keys(CORNER_OF_DIGIT)
    .filter(isPhoneKey)
    .find((digit) => CORNER_OF_DIGIT[digit] === corner);

export function sticksWithDiagonals({ pad, diagonals }: ControllerMapping): { l: boolean; r: boolean } {
  const hasDiagonals = (stick: string) => diagonals !== 'off' || /^\d$/.test(pad[`${stick}-up`] ?? '');
  return { l: hasDiagonals('l'), r: hasDiagonals('r') };
}

export function phoneKeysFor(heldInputs: Iterable<string>, { pad, diagonals }: ControllerMapping): Set<PhoneKey> {
  const inputs = new Set(heldInputs);
  const keys = new Set<PhoneKey>();
  for (const group of Object.values(DIRECTION_GROUPS)) {
    const held = group.filter((input) => inputs.has(input));
    const arrows = held.map((input) => GROUP_KEYS.arrows[GROUP_KEYS.digits.findIndex((key) => key === pad[input])]);
    const digit = digitInCorner(arrows.join('-'));
    if (!digit) continue;
    keys.add(digit);
    for (const input of held) inputs.delete(input);
  }
  for (const input of inputs) {
    const action = pad[input];
    if (isPhoneKey(action)) keys.add(action);
  }
  if (diagonals !== 'numbers') return keys;
  const arrows = GROUP_KEYS.arrows.filter((arrow) => keys.has(arrow));
  const digit = digitInCorner(arrows.join('-'));
  if (!digit) return keys;
  for (const arrow of arrows) keys.delete(arrow);
  return keys.add(digit);
}

export class ControllerKeys {
  private readonly mapping: () => ControllerMapping;
  private readonly press: (key: PhoneKey, isDown: boolean) => void;
  private pressedKeys = new Set<PhoneKey>();
  private ignoredUntil = 0;

  constructor(mapping: () => ControllerMapping, press: (key: PhoneKey, isDown: boolean) => void) {
    this.mapping = mapping;
    this.press = press;
  }

  ignoreHeldButtons(): void {
    this.ignoredUntil = performance.now();
  }

  releaseAll(): void {
    const released = this.pressedKeys;
    this.pressedKeys = new Set();
    this.ignoreHeldButtons();
    for (const key of released) this.press(key, false);
  }

  hold(heldSince: ReadonlyMap<string, number>): void {
    const mapping = this.mapping();
    const inputs = [...heldSince].filter(([input, since]) => since >= this.ignoredUntil && mapping.pad[input]);
    const keys = phoneKeysFor(
      inputs.map(([input]) => input),
      mapping,
    );
    const previousKeys = this.pressedKeys;
    this.pressedKeys = keys;
    for (const key of previousKeys) if (!keys.has(key)) this.press(key, false);
    for (const key of keys) if (!previousKeys.has(key)) this.press(key, true);
  }
}
