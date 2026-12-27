// The phone's keys and what presses them.

/** name, MIDP code, label */
export const KEYS = [
  ['up', -1, 'Up'],
  ['down', -2, 'Down'],
  ['left', -3, 'Left'],
  ['right', -4, 'Right'],
  ['fire', -5, 'Fire'],
  ['softl', -6, 'Left soft key'],
  ['softr', -7, 'Right soft key'],
  ...'1234567890'.split('').map((d) => [d, d.charCodeAt(0), d]),
  ['star', 42, '*'],
  ['hash', 35, '#'],
];
export const CODE = Object.fromEntries(KEYS.map(([n, c]) => [n, c]));
export const LABEL = Object.fromEntries(KEYS.map(([n, , l]) => [n, l]));

export const KEYBOARD = {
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
  ...Object.fromEntries('1234567890'.split('').map((d) => ['Digit' + d, d])),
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

/** Inputs of a standard controller. `b` and a number is a button; `l` and `r` are the sticks. The right stick is
 *  the digits as they lie round the 5: between two directions it gives the digit in that corner. Besides
 *  the phone's keys a button can do two things of the player's own, `pause` and `keep` (save this moment). */
export const PAD = {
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

export function codeName(code) {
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
  constructor(send) {
    this.send = send;
    this.held = new Map();
  }
  set(name, by, down) {
    const s = this.held.get(name) ?? new Set();
    const was = s.size;
    if (down) s.add(by);
    else s.delete(by);
    this.held.set(name, s);
    if (!was && s.size) this.send(name, true);
    if (was && !s.size) this.send(name, false);
  }
  clear() {
    for (const [n, s] of this.held) if (s.size) this.send(n, false);
    this.held.clear();
  }
}
