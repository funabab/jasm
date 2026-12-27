import { oneOf } from '../../shared/guards.ts';

const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'] as const;
export const PHONE_KEYS = ['up', 'down', 'left', 'right', 'fire', 'softl', 'softr', ...DIGITS, 'star', 'hash'] as const;

export type PhoneKey = (typeof PHONE_KEYS)[number];
export type ControllerAction = PhoneKey | 'pause' | 'keep';

export const isPhoneKey = oneOf(...PHONE_KEYS);
export const isControllerAction = oneOf<ControllerAction>(...PHONE_KEYS, 'pause', 'keep');

export const KEY_CODES: Record<PhoneKey, number> = {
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

export const KEY_LABELS: Record<PhoneKey, string> = {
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

const NUMBER_PAD_BY_POSITION: Record<string, PhoneKey> = {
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

export const DEFAULT_KEYBOARD: Record<string, PhoneKey> = {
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
  ...Object.fromEntries(DIGITS.map((digit) => ['Digit' + digit, digit])),
  Minus: 'star',
  Equal: 'hash',
  ...NUMBER_PAD_BY_POSITION,
};

export const DEFAULT_CONTROLLER: Record<string, ControllerAction> = {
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

export function keyboardKeyName(keyboardCode: string): string {
  return keyboardCode
    .replace(/^Key|^Digit/, '')
    .replace(/^Numpad/, 'Num ')
    .replace('Arrow', '')
    .replace('Minus', '-')
    .replace('Equal', '=')
    .replace('Multiply', '*')
    .replace('Decimal', '.');
}

export class KeyPresser {
  private readonly send: (key: PhoneKey, down: boolean) => void;
  private readonly sourcesHolding = new Map<PhoneKey, Set<string>>();

  constructor(send: (key: PhoneKey, down: boolean) => void) {
    this.send = send;
  }

  set(key: PhoneKey, source: string, down: boolean): void {
    const sources = this.sourcesHolding.get(key) ?? new Set<string>();
    const wasHeld = sources.size > 0;
    if (down) sources.add(source);
    else sources.delete(source);
    this.sourcesHolding.set(key, sources);
    const isHeld = sources.size > 0;
    if (isHeld !== wasHeld) this.send(key, isHeld);
  }

  releaseAll(): void {
    for (const [key, sources] of this.sourcesHolding) if (sources.size) this.send(key, false);
    this.sourcesHolding.clear();
  }
}
