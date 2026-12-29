import type { Machine } from '../machine/machine.ts';
import { LETTERS_ON_KEYS } from './letter-table.ts';

export type PressSpeed = keyof typeof PRESS_TIMES;
export interface TypingHabits {
  pressesBeforeLetter: number;
  eraseKey: number;
  otherKeyWaitMs: number;
  sameKeyWaitMs: number;
  speed: PressSpeed;
  digitPlaces: (number | null)[];
}

type Playable = Pick<Machine, 'advance' | 'key'>;

const WORK_PER_PHONE_MS = 20000;
const LONGEST_STEP_MS = 8;
const PRESS_TIMES = { quick: { heldMs: 150, releasedMs: 100 }, slow: { heldMs: 220, releasedMs: 160 } } as const;
export const DEFAULT_WAIT_MS = 1500;
export const CLEAR_KEY = -8;
export const KEY_2 = 50;
const KEY_0 = 48;
const KEY_1 = 49;

export function runToEnd<T>(work: Generator<unknown, T>): T {
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
  }
}

export function* advance(machine: Playable, clock: number, ms: number): Generator<void, number> {
  const end = clock + ms;
  let resumedAt = performance.now();
  while (clock < end) {
    const idleMs = machine.advance(clock, WORK_PER_PHONE_MS);
    clock = Math.min(end, clock + (idleMs > 0 ? idleMs : 1));
    if (performance.now() - resumedAt > LONGEST_STEP_MS) {
      yield;
      resumedAt = performance.now();
    }
  }
  return clock;
}

export function* pressKey(
  machine: Playable,
  clock: number,
  key: number,
  times: number,
  speed: PressSpeed,
): Generator<void, number> {
  const { heldMs, releasedMs } = PRESS_TIMES[speed];
  for (let i = 0; i < times; i++) {
    machine.key(key, true);
    clock = yield* advance(machine, clock, heldMs);
    machine.key(key, false);
    clock = yield* advance(machine, clock, releasedMs);
  }
  return clock;
}

export class LetterWriter {
  habits: TypingHabits = {
    pressesBeforeLetter: 0,
    eraseKey: CLEAR_KEY,
    otherKeyWaitMs: 0,
    sameKeyWaitMs: DEFAULT_WAIT_MS,
    speed: 'quick',
    digitPlaces: [],
  };
  private lastKey = 0;
  private otherKeyFreeAt = 0;
  private sameKeyFreeAt = 0;

  type(machine: Playable, clock: number, character: string): number {
    const keyPresses = this.keyPressesFor(character);
    if (!keyPresses) return clock;
    const [key, times] = keyPresses;
    const freeAt = key === this.lastKey ? this.sameKeyFreeAt : this.otherKeyFreeAt;
    if (clock < freeAt) clock = runToEnd(advance(machine, clock, freeAt - clock));
    clock = runToEnd(pressKey(machine, clock, key, times, this.habits.speed));
    this.lastKey = character === '\b' ? 0 : key;
    this.otherKeyFreeAt = clock + this.habits.otherKeyWaitMs;
    this.sameKeyFreeAt = clock + this.habits.sameKeyWaitMs;
    return clock;
  }

  private keyPressesFor(character: string): [key: number, times: number] | null {
    const { pressesBeforeLetter: before, eraseKey, digitPlaces } = this.habits;
    if (character === '\b') return [eraseKey, 1];
    if (character === '#' || character === '*') return [character.charCodeAt(0), 1];
    if (character === ' ') return [KEY_0, before ? 2 : 1];
    if (character === '0') return [KEY_0, before ? 1 : 2];
    if (character === '1') return [KEY_1, 1];
    const capital = character.toUpperCase().charAt(0);
    const isDigit = /[2-9]/.test(character);
    const key = isDigit
      ? character.charCodeAt(0) - KEY_2
      : LETTERS_ON_KEYS.findIndex((letters) => letters.includes(capital));
    const place = isDigit ? digitPlaces[key] : LETTERS_ON_KEYS[key]?.indexOf(capital);
    return place === undefined || place === null ? null : [KEY_2 + key, before + 1 + place];
  }
}
