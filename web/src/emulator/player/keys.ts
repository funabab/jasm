// The phone's keys and what presses them.
import { oneOf } from '../../shared/guards.ts';

const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'] as const;
const NAMES = ['up', 'down', 'left', 'right', 'fire', 'softl', 'softr', ...DIGITS, 'star', 'hash'] as const;
/** A key of the phone. */
export type Key = (typeof NAMES)[number];
export const isKey = oneOf(...NAMES);
/** Their codes in MIDP. */
export const CODE: Record<Key, number> = {
  up: -1,
  down: -2,
  left: -3,
  right: -4,
  fire: -5,
  softl: -6,
  softr: -7,
  1: 49,
  2: 50,
  3: 51,
  4: 52,
  5: 53,
  6: 54,
  7: 55,
  8: 56,
  9: 57,
  0: 48,
  star: 42,
  hash: 35,
};
export const LABEL: Record<Key, string> = {
  up: 'Up',
  down: 'Down',
  left: 'Left',
  right: 'Right',
  fire: 'Fire',
  softl: 'Left soft key',
  softr: 'Right soft key',
  1: '1',
  2: '2',
  3: '3',
  4: '4',
  5: '5',
  6: '6',
  7: '7',
  8: '8',
  9: '9',
  0: '0',
  star: '*',
  hash: '#',
};
/** name, MIDP code, label */
export const KEYS: readonly [Key, number, string][] = NAMES.map((k) => [k, CODE[k], LABEL[k]]);

/** What a key of a keyboard presses, by its `KeyboardEvent.code`. */
export const KEYBOARD: Record<string, Key> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  Enter: 'fire',
  Space: 'fire',
  KeyQ: 'softl',
  KeyE: 'softr',
  F1: 'softl',
  F2: 'softr',
  Backspace: 'softr',
  KeyW: 'up',
  KeyS: 'down',
  KeyA: 'left',
  KeyD: 'right',
  ...Object.fromEntries(DIGITS.map((d) => ['Digit' + d, d])),
  Minus: 'star',
  Equal: 'hash',
  // The number pad matches the phone by position: its top row is the phone's 1 2 3.
  Numpad7: '1',
  Numpad8: '2',
  Numpad9: '3',
  Numpad4: '4',
  Numpad5: '5',
  Numpad6: '6',
  Numpad1: '7',
  Numpad2: '8',
  Numpad3: '9',
  Numpad0: '0',
  NumpadMultiply: 'star',
  NumpadDecimal: 'hash',
  NumpadEnter: 'fire',
};

/** What a button of a controller does: a key of the phone, or one of the two things of the player's own. */
export type Act = Key | 'pause' | 'keep';
export const isAct = oneOf<Act>(...NAMES, 'pause', 'keep');
/** Inputs of a standard controller. `b` and a number is a button; `l` and `r` are the sticks. The right stick is
 *  the digits as they lie round the 5: between two directions it gives the digit in that corner. Besides
 *  the phone's keys a button can do two things of the player's own, `pause` and `keep` (save this moment). */
export const PAD: Record<string, Act> = {
  b12: 'up',
  b13: 'down',
  b14: 'left',
  b15: 'right',
  'l-up': 'up',
  'l-down': 'down',
  'l-left': 'left',
  'l-right': 'right',
  'r-up': '2',
  'r-down': '8',
  'r-left': '4',
  'r-right': '6',
  b0: 'fire',
  b1: 'softr',
  b2: 'star',
  b3: '0',
  b4: 'softl',
  b5: 'softr',
  b6: '1',
  b7: '3',
  b8: 'hash',
  b9: 'pause',
  b10: '5',
  b11: '5',
};

export function codeName(code: string): string {
  return code
    .replace(/^Key|^Digit/, '')
    .replace(/^Numpad/, 'Num ')
    .replace('Arrow', '')
    .replace('Minus', '-')
    .replace('Equal', '=')
    .replace('Multiply', '*')
    .replace('Decimal', '.');
}

/** Presses phone keys on behalf of several inputs; a key goes up when the last one lets go. */
export class Presser {
  private readonly send: (key: Key, down: boolean) => void;
  private readonly held = new Map<Key, Set<string>>();
  constructor(send: (key: Key, down: boolean) => void) {
    this.send = send;
  }
  set(name: Key, by: string, down: boolean): void {
    const s = this.held.get(name) ?? new Set<string>();
    const was = s.size;
    if (down) s.add(by);
    else s.delete(by);
    this.held.set(name, s);
    if (!was && s.size) this.send(name, true);
    if (was && !s.size) this.send(name, false);
  }
  clear(): void {
    for (const [n, s] of this.held) if (s.size) this.send(n, false);
    this.held.clear();
  }
}
