import type { Machine } from '../machine/machine.ts';

export interface KeyScript {
  keys?: string;
  until: number;
}
export interface Opening extends KeyScript {
  again?: string;
  span?: number;
  rounds?: number;
}
type KeyEvent = [at: number, code: number, isDown: boolean];

export const OPENING_START_TIME = 1.7e12;
export const WORK_PER_TURN = 100000;
export const MAX_TURNS_PER_STEP = 12;
export const MIN_STEP_MS = 5;
export const TAP_MS = 90;

export function parseKeys(keys = ''): KeyEvent[] {
  const events = keys
    .split(' ')
    .filter(Boolean)
    .flatMap((word): KeyEvent[] => {
      const [time = '', key = ''] = word.split(':');
      const at = +time;
      if (key.startsWith('d')) return [[at, +key.slice(1), true]];
      if (key.startsWith('u')) return [[at, +key.slice(1), false]];
      return [
        [at, +key, true],
        [at + TAP_MS, +key, false],
      ];
    });
  return events.sort(([a], [b]) => a - b);
}

const discardSound = (machine: Machine) => void machine.audio();

export function* playScript(
  machine: Machine,
  { keys, until }: KeyScript,
  { yieldAfterMs = 12, yieldEveryGameMs = 0 }: { yieldAfterMs?: number; yieldEveryGameMs?: number } = {},
): Generator<number, number> {
  const keyEvents = parseKeys(keys);
  let nextEvent = 0;
  let now = 0;
  let resumedAt = performance.now();
  let nextYield = yieldEveryGameMs;
  while (now < until && !machine.hasEnded && !machine.fault) {
    for (let event; (event = keyEvents[nextEvent]) && event[0] <= now; nextEvent++) machine.key(event[1], event[2]);
    let idleMs = 0;
    for (let turn = 0; turn < MAX_TURNS_PER_STEP && idleMs <= 0; turn++)
      idleMs = machine.advance(OPENING_START_TIME + now, WORK_PER_TURN);
    now = Math.min(until, keyEvents[nextEvent]?.[0] ?? until, now + Math.max(MIN_STEP_MS, idleMs));
    discardSound(machine);
    if (yieldEveryGameMs ? now >= nextYield : performance.now() - resumedAt > yieldAfterMs) {
      yield now;
      nextYield = now + yieldEveryGameMs;
      resumedAt = performance.now();
    }
  }
  return now;
}

export class RepeatingKeys {
  laps = 0;
  private readonly machine: Machine;
  private readonly lapMs: number;
  private lapStart: number;
  private keyEvents: KeyEvent[];
  private nextEvent = 0;
  private readonly heldKeys = new Set<number>();

  constructor(machine: Machine, { again, span = 0 }: Pick<Opening, 'again' | 'span'>, now: number) {
    this.machine = machine;
    this.lapMs = span;
    this.lapStart = now;
    this.keyEvents = parseKeys(again);
  }

  pressDueKeys(now: number): number {
    for (;;) {
      const isLapOver = this.nextEvent > 0 && this.nextEvent === this.keyEvents.length;
      if (isLapOver) {
        this.nextEvent = 0;
        this.lapStart += this.lapMs;
        this.laps++;
      }
      const event = this.keyEvents[this.nextEvent];
      if (!event) return Infinity;
      const [at, code, isDown] = event;
      const msUntilEvent = this.lapStart + at - now;
      if (msUntilEvent > 0) return msUntilEvent;
      this.machine.key(code, isDown);
      this.nextEvent++;
      if (isDown) this.heldKeys.add(code);
      else this.heldKeys.delete(code);
    }
  }

  stop(): void {
    for (const code of this.heldKeys) this.machine.key(code, false);
    this.heldKeys.clear();
    this.keyEvents = [];
  }
}

const FIRE = -5;
const LEFT_SOFT_KEY = -6;
const RIGHT_SOFT_KEY = -7;
const DIGIT_5 = 53;

function tapInTurn(codes: number[], intervalMs: number): string {
  const taps: string[] = [];
  for (let at = 2000, i = 0; at < 40000; at += intervalMs, i++) taps.push(`${at}:${codes[i % codes.length]}`);
  return taps.join(' ');
}

export const STANDARD_KEYS: Record<string, string> = {
  a: tapInTurn([FIRE], 700),
  b: tapInTurn([FIRE, LEFT_SOFT_KEY, DIGIT_5], 700),
  c: tapInTurn([DIGIT_5, RIGHT_SOFT_KEY, FIRE, LEFT_SOFT_KEY], 900),
  z: '',
};

export const standardScript = (still: string): Required<KeyScript> => ({
  keys: STANDARD_KEYS[still.charAt(0)] ?? '',
  until: +still.slice(1),
});
