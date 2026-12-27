// Takes a game through its opening (loading, language, sound, menus) out of sight, on a clock
// that runs as fast as the device can.
//
// An opening is `{ keys, until }`: the presses, written as for `jasm --keys` ("3000:-5" taps
// fire at 3 s, "4000:d-4" and "5000:u-4" hold right for a second), and the moment play begins,
// both in milliseconds of the phone's time. The clock starts at the same date every time and work
// is handed out in the same portions, so a game does the same thing on every device.
import type { Machine } from '../machine/machine.ts';

/** The way to a moment of a game. */
export interface Way {
  keys?: string;
  until: number;
}
/** The way into play, and what shows the game off from there: `again`, every `span` milliseconds, `rounds` times. */
export interface Opening extends Way {
  again?: string;
  span?: number;
  rounds?: number;
}
type Press = [at: number, code: number, down: boolean];

/** The date on the phone when an opening starts. A game takes its random numbers from it. */
export const DAWN = 1.7e12;
/** How work is handed out while nobody watches. finder-worker.ts plays by the same, or its keys would come at another moment. */
export const WORK = 100000;
export const TURNS = 12;
export const STEP = 5;
export const TAP = 90;

export function presses(keys: string | undefined): Press[] {
  return (keys ?? '')
    .split(' ')
    .filter(Boolean)
    .flatMap((w): Press[] => {
      const [at = '', k = ''] = w.split(':');
      const code = +k.replace(/^[du]/, '');
      return k[0] === 'd'
        ? [[+at, code, true]]
        : k[0] === 'u'
          ? [[+at, code, false]]
          : [
              [+at, code, true],
              [+at + TAP, code, false],
            ];
    })
    .sort((a, b) => a[0] - b[0]);
}

/**
 * Plays `machine`, opened at DAWN, from `at` up to `until`, a slice at a time so that the caller
 * can see to other things: yields the time reached about every `slice` milliseconds of real time,
 * or, when `every` is given, once in so many milliseconds of the phone's. Ends early when the game does.
 */
export function* play(
  machine: Machine,
  { keys, until }: Way,
  { slice = 12, every = 0 }: { slice?: number; every?: number } = {},
): Generator<number, number> {
  const due = presses(keys);
  let k = 0;
  let now = 0;
  let t = performance.now();
  let next = every;
  while (now < until && !machine.ended && !machine.fault) {
    for (let p; (p = due[k]) && p[0] <= now; k++) machine.key(p[1], p[2]);
    let wait = 0;
    for (let i = 0; i < TURNS && wait <= 0; i++) wait = machine.advance(DAWN + now, WORK);
    // Nothing happens before the game wants to run again or a key goes down.
    now = Math.min(until, due[k]?.[0] ?? until, now + Math.max(STEP, wait));
    machine.audio(); // made all the same, and in the way if nobody fetches it
    if (every ? now >= next : performance.now() - t > slice) {
      yield now;
      next = now + every;
      t = performance.now();
    }
  }
  return now;
}

/** Presses that go round: `{ again, span }` played over and over, `span` milliseconds each time, until `stop`. */
export class Round {
  /** How often it went round. */
  laps = 0;
  private readonly machine: Machine;
  private readonly span: number;
  private from: number;
  private due: Press[];
  private k = 0;
  private readonly held = new Set<number>();
  constructor(machine: Machine, { again, span = 0 }: Pick<Opening, 'again' | 'span'>, now: number) {
    this.machine = machine;
    this.span = span;
    this.from = now;
    this.due = presses(again);
  }
  /** Presses what is due at `now`; answers how long until the next press. */
  at(now: number): number {
    for (;;) {
      if (this.k && this.k === this.due.length) {
        this.k = 0;
        this.from += this.span;
        this.laps++;
      }
      const p = this.due[this.k];
      if (!p) return Infinity;
      const [t, code, down] = p;
      const wait = this.from + t - now;
      if (wait > 0) return wait;
      this.machine.key(code, down);
      this.k++;
      if (down) this.held.add(code);
      else this.held.delete(code);
    }
  }
  stop(): void {
    for (const code of this.held) this.machine.key(code, false);
    this.held.clear();
    this.due = [];
  }
}

/**
 * The ways into a game nobody wrote an opening for, by name. `still` in a game list is one of
 * these letters and the time of the picture: `a12500`; empty, the game shows nothing worth one.
 */
const beat = (codes: number[], from: number, gap: number, to: number) => {
  const out: string[] = [];
  for (let t = from, i = 0; t < to; t += gap, i++) out.push(`${t}:${codes[i % codes.length]}`);
  return out.join(' ');
};
export const WAYS: Record<string, string> = {
  a: beat([-5], 2000, 700, 40000),
  b: beat([-5, -6, 53], 2000, 700, 40000),
  c: beat([53, -7, -5, -6], 2000, 900, 40000),
  z: '',
};
export const way = (still: string): Required<Way> => ({
  keys: WAYS[still.charAt(0)] ?? '',
  until: +still.slice(1),
});

// What the phone's own menus, lists and forms are drawn on. A menu over a game is no picture of it.
const PAPER = 0x0c0c0c;
/** What a picture must rate to be shown at all. */
export const WORTH = 0.02;
/** How much there is to see in a picture of BGRA bytes: 0 for an empty screen or plain text, up to about 1. */
export function rate(px: Uint8Array, width: number): number {
  const a = new Uint32Array(px.buffer, px.byteOffset, px.length >> 2);
  const hues = new Map<number, number>();
  let edges = 0;
  a.forEach((c, i) => {
    if (i % 3 === 0) hues.set(c, (hues.get(c) ?? 0) + 1);
    if (i >= width && c !== a[i - 1] && c !== a[i - width]) edges++;
  });
  let most = 0;
  for (const n of hues.values()) if (n > most) most = n;
  const flat = (most * 3) / a.length;
  const paper = ((hues.get((PAPER | 0xff000000) >>> 0) ?? 0) * 3) / a.length;
  return (
    Math.min(1, (edges / a.length) * 2.5) *
    Math.min(1, hues.size / 48) *
    Math.max(0.02, 1 - Math.max(0, flat - 0.3) * 1.6) *
    Math.max(0.2, 1 - paper * 5)
  );
}
