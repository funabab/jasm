// Takes a game through its opening (loading, language, sound, menus) out of sight, on a clock
// that runs as fast as the device can.
//
// An opening is `{ keys, until }`: the presses, written as for `jasm --keys` ("3000:-5" taps
// fire at 3 s, "4000:d-4" and "5000:u-4" hold right for a second), and the moment play begins,
// both in milliseconds of the phone's time. The clock starts at the same date every time and work
// is handed out in the same portions, so a game does the same thing on every device.

/** The date on the phone when an opening starts. A game takes its random numbers from it. */
export const DAWN = 1.7e12;
/** How work is handed out while nobody watches. finder-worker.js plays by the same, or its keys would come at another moment. */
export const WORK = 100000;
export const TURNS = 12;
export const STEP = 5;
export const TAP = 90;

export function presses(keys) {
  return (keys ?? '')
    .split(' ')
    .filter(Boolean)
    .flatMap((w) => {
      const [at, k] = w.split(':');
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
export function* play(machine, { keys, until }, { slice = 12, every = 0 } = {}) {
  const due = presses(keys);
  let k = 0;
  let now = 0;
  let t = performance.now();
  let next = every;
  while (now < until && !machine.ended && !machine.fault) {
    while (k < due.length && due[k][0] <= now) {
      machine.key(due[k][1], due[k][2]);
      k++;
    }
    let wait = 0;
    for (let i = 0; i < TURNS && wait <= 0; i++) wait = machine.advance(DAWN + now, WORK);
    // Nothing happens before the game wants to run again or a key goes down.
    now = Math.min(until, k < due.length ? due[k][0] : until, now + Math.max(STEP, wait));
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
  constructor(machine, { again, span }, now) {
    Object.assign(this, { machine, span, from: now, due: presses(again), k: 0, laps: 0, held: new Set() });
  }
  /** Presses what is due at `now`; answers how long until the next press. */
  at(now) {
    if (!this.due.length) return Infinity;
    for (;;) {
      if (this.k === this.due.length) {
        this.k = 0;
        this.from += this.span;
        this.laps++;
      }
      const [t, code, down] = this.due[this.k];
      const wait = this.from + t - now;
      if (wait > 0) return wait;
      this.machine.key(code, down);
      this.k++;
      if (down) this.held.add(code);
      else this.held.delete(code);
    }
  }
  stop() {
    for (const code of this.held) this.machine.key(code, false);
    this.held.clear();
    this.due = [];
  }
}

/**
 * The ways into a game nobody wrote an opening for, by name. `still` in a game list is one of
 * these letters and the time of the picture: `a12500`; empty, the game shows nothing worth one.
 */
const beat = (codes, from, gap, to) => {
  const out = [];
  for (let t = from, i = 0; t < to; t += gap, i++) out.push(`${t}:${codes[i % codes.length]}`);
  return out.join(' ');
};
export const WAYS = {
  a: beat([-5], 2000, 700, 40000),
  b: beat([-5, -6, 53], 2000, 700, 40000),
  c: beat([53, -7, -5, -6], 2000, 900, 40000),
  z: '',
};
export const way = (still) => ({ keys: WAYS[still[0]] ?? '', until: +still.slice(1) });

// What the phone's own menus, lists and forms are drawn on. A menu over a game is no picture of it.
const PAPER = 0x0c0c0c;
/** What a picture must rate to be shown at all. */
export const WORTH = 0.02;
/** How much there is to see in a picture of BGRA bytes: 0 for an empty screen or plain text, up to about 1. */
export function rate(px, width) {
  const a = new Uint32Array(px.buffer, px.byteOffset, px.length >> 2);
  const hues = new Map();
  let edges = 0;
  for (let i = 0; i < a.length; i++) {
    if (i % 3 === 0) hues.set(a[i], (hues.get(a[i]) ?? 0) + 1);
    if (i >= width && a[i] !== a[i - 1] && a[i] !== a[i - width]) edges++;
  }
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
