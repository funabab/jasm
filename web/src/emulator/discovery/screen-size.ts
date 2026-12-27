// Which screen a game was made for, asked of the game itself: it runs out of sight on two screens
// no phone ever had, and what it draws at the same size on both is its own idea of a screen. File
// names are not asked; they are often wrong. Used by the page (size-worker.ts) for files the
// visitor adds, and by tools/library for the list that comes with the site.
//
//   sizeOf({ jar, attrs }) -> { sizes: [[w, h], ...], how }     the likeliest first
//
// `how`: 'own' the game draws at this size whatever the screen; 'any' it lays itself out for the
// screen it finds, and the size is the one its pictures are for; 'unsure' the first is a guess.
import { Machine, probe } from '../machine/machine.ts';
import type { Bytes } from '../machine/machine.ts';
import type { Sizes, Start, Still } from '../messages.ts';
import { play, rate, DAWN, WAYS } from './game-opening.ts';
import type { Pair } from '../player/rotation.ts';

/** Screens and canvases (a screen less the phone's own bars) that phones had. */
export const PHONES = [
  '96x65',
  '101x80',
  '120x160',
  '128x96',
  '128x128',
  '128x149',
  '128x160',
  '130x130',
  '132x176',
  '176x144',
  '176x182',
  '176x204',
  '176x208',
  '176x220',
  '208x208',
  '208x320',
  '220x176',
  '240x260',
  '240x298',
  '240x320',
  '240x400',
  '240x432',
  '320x240',
  '320x480',
  '352x416',
  '360x480',
  '360x640',
  '400x240',
  '480x320',
  '480x800',
  '640x360',
];
const apart = (s: string): Pair => {
  const [w = 0, h = 0] = s.split('x').map(Number);
  return [w, h];
};
const known = new Set(PHONES);
const phones = PHONES.map(apart);
const ODD: [Pair, Pair] = [
  [251, 337],
  [197, 229],
];
const PLAY = 20000;
const CLIP = 1;
const BOX = 2;
const PICTURE = 3;
const BUFFER = 4;
const PIXELS = 5;
const FRAME = 6;
const WEIGHT: Record<number, number> = { [CLIP]: 3, [BOX]: 3, [PICTURE]: 3, [BUFFER]: 3, [PIXELS]: 4, [FRAME]: 2 };

type Subject = Pick<Start, 'jar' | 'attrs'>;
/** What was drawn: a size, a width or a height to the kinds of drawing. */
type Kinds<K> = Map<K, Set<number>>;
interface Drawn {
  own: Kinds<string>;
  middle: Kinds<string>;
  wide: Kinds<number>;
  high: Kinds<number>;
  full: Set<number>;
}

/** Plays a while; `look(machine, at)` is called twice a second of the phone's time. `most` caps the real time. */
function run(
  o: Subject,
  [width, height]: Pair,
  way: string,
  most: number,
  look: ((m: Machine, at: number) => void) | null,
  watch = false,
): Machine {
  const m = new Machine({
    jar: o.jar,
    attrs: (o.attrs ? o.attrs.replace(/\s*$/, '\n') : '') + '@microedition.locale: en-US\n',
    width,
    height,
    now: DAWN,
  });
  const t = performance.now();
  if (watch) m.watch = true;
  let next = 500;
  // A game that works without a pause does little in much time, so the clock is looked at more often than the screen.
  for (const at of play(m, { keys: WAYS[way], until: PLAY }, { every: 100 })) {
    if (at >= next) {
      look?.(m, at);
      next += 500;
    }
    if (performance.now() - t > most) break;
  }
  return m;
}
/** What was drawn on one odd screen along the `ways` into the game, added to `had`: `w x h` to the kinds of drawing. */
function drawn(
  o: Subject,
  screen: Pair,
  ways: string,
  most: number,
  had: Drawn = { own: new Map(), middle: new Map(), wide: new Map(), high: new Map(), full: new Set() },
): Drawn {
  const put = <K>(m: Kinds<K>, k: K, v: number) => {
    const s = m.get(k);
    if (s) s.add(v);
    else m.set(k, new Set([v]));
  };
  for (const way of ways) {
    const m = run(o, screen, way, most, null, true);
    const s = m.seen;
    for (let i = 0; i < s.length; i += 6) {
      const [what = 0, w = 0, h = 0, mid = 0, whole = 0] = s.subarray(i, i + 5);
      if (mid) {
        if (whole && (what === PICTURE || what === PIXELS)) put(had.middle, `${w}x${h}`, what);
      } else if (w === screen[0] && h === screen[1]) had.full.add(what);
      else if (w === screen[0]) {
        if (whole) put(had.high, h, what);
      } else if (h === screen[1]) {
        if (whole) put(had.wide, w, what);
      } else put(had.own, `${w}x${h}`, what);
    }
    m.close();
  }
  return had;
}
/** The phone's screen that a size only just misses: undefined when there is none. */
function close([w, h]: Pair): Pair | undefined {
  const off = ([a, b]: Pair) => Math.abs(a - w) + Math.abs(b - h);
  return phones.filter(([a, b]) => Math.abs(a - w) <= 3 && Math.abs(b - h) <= 3).sort((p, q) => off(p) - off(q))[0];
}
/** What is the same on both screens. */
const both = <K>(a: Kinds<K>, b: Kinds<K>): Map<K, number[]> =>
  new Map(
    [...a].map(([k, v]): [K, number[]] => [k, [...v].filter((x) => b.get(k)?.has(x))]).filter(([, v]) => v.length),
  );

/** How much of the larger size stays bare when a game runs there though it draws only the smaller: 0 to 1 of the pictures looked at. */
function bare(o: Subject, [w, h]: Pair, [sw, sh]: Pair, most: number): number {
  let n = 0;
  let empty = 0;
  const px = new Uint8Array(w * h * 4);
  const a = new Uint32Array(px.buffer);
  run(o, [w, h], 'a', most, (m) => {
    m.pixels(px);
    if (rate(px, w) < 0.02) return; // nothing to see yet
    n++;
    const flat = (x0: number, y0: number, x1: number, y1: number) => {
      const c = a[y0 * w + x0];
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (a[y * w + x] !== c) return false;
      return true;
    };
    if ((sh >= h || flat(0, sh, Math.min(w, sw), h)) && (sw >= w || flat(sw, 0, w, Math.min(h, sh)))) empty++;
  }).close();
  return n ? empty / n : 0;
}

/** How wide and high the game's pictures get on a screen larger than it knows: past that every column, or row, is like the last. */
function reach(o: Subject, [w, h]: Pair, most: number): Pair {
  let wide = 0;
  let high = 0;
  const px = new Uint8Array(w * h * 4);
  const a = new Uint32Array(px.buffer);
  run(o, [w, h], 'a', most, (m) => {
    m.pixels(px);
    if (rate(px, w) < 0.02) return;
    const column = (x: number) => {
      for (let y = 0; y < h; y++) if (a[y * w + x] !== a[y * w + w - 1]) return true;
      return false;
    };
    const row = (y: number) => {
      for (let x = 0; x < w; x++) if (a[y * w + x] !== a[(h - 1) * w + x]) return true;
      return false;
    };
    let x = w;
    let y = h;
    while (x > wide && !column(x - 1)) x--;
    while (y > high && !row(y - 1)) y--;
    wide = Math.max(wide, x);
    high = Math.max(high, y);
  }).close();
  return [wide, high];
}
/** The most common phone of each width and height, for when only one is known. */
const USUAL = [
  '240x320',
  '176x208',
  '128x128',
  '101x80',
  '96x65',
  '120x160',
  '132x176',
  '208x208',
  '320x240',
  '240x400',
  '360x640',
].map(apart);
export function sizeOf(o: Subject, { most = 1500 }: { most?: number } = {}): Sizes {
  let guess = '';
  try {
    guess = probe(o.jar).screen;
  } catch {
    /* not a JAR it can read */
  }
  const a = drawn(o, ODD[0], 'ab', most);
  const b = drawn(o, ODD[1], 'ab', most);
  let r = judge(o, a, b, guess, most);
  // Another way in may lead further.
  if (r.how !== 'own') {
    drawn(o, ODD[0], 'c', most, a);
    drawn(o, ODD[1], 'c', most, b);
    r = judge(o, a, b, guess, most);
  }
  return r;
}
function judge(o: Subject, A: Drawn, B: Drawn, guess: string, most: number): Sizes {
  const own = both(A.own, B.own);
  const middle = both(A.middle, B.middle);
  const high = both(A.high, B.high);
  const wide = both(A.wide, B.wide);
  const full = [...A.full].some((x) => B.full.has(x));
  const list = (all: (string | undefined)[]) => [...new Set(all)].flatMap((s) => (s ? [apart(s)] : []));
  const phoneHigh = [...high.keys()].filter((h) => phones.some((p) => p[1] === h));
  const phoneWide = [...wide.keys()].filter((w) => phones.some((p) => p[0] === w));
  // A buffer that never comes to the screen in one piece says little of a game that fills the whole of any screen.
  const mark = [...own]
    .filter(([k, v]) => known.has(k) && !(full && v.every((x) => x === BUFFER)))
    .map(([k, v]): [string, number] => [
      k,
      v.reduce((n, x) => n + (WEIGHT[x] ?? 0), 0) +
        (phoneHigh.includes(apart(k)[1]) || phoneWide.includes(apart(k)[0]) ? 3 : 0),
    ])
    .sort((a, b) => b[1] - a[1]);
  const first = mark[0];
  if (first) {
    // Two sizes with as much for each: the larger, unless the game leaves the rest of it bare.
    const tied = mark
      .filter(([, n]) => n === first[1])
      .map(([k]) => apart(k))
      .sort((a, b) => b[0] * b[1] - a[0] * a[1]);
    let best = tied[0] ?? apart(first[0]);
    for (const next of tied.slice(1)) {
      if (bare(o, best, next, most) <= 0.6) break;
      best = next;
    }
    // The next smaller one, when the larger was only painted over: a row of the phone's own may be all there is below the picture.
    for (const [k] of mark) {
      const s = apart(k);
      if (s[0] <= best[0] && s[1] <= best[1] && s[0] * s[1] < best[0] * best[1] && bare(o, best, s, most) > 0.8)
        best = s;
    }
    return { how: 'own', sizes: list([best.join('x'), ...mark.map(([k]) => k)]) };
  }
  // The width of the screen but a height of its own, or the other way round: pictures as wide as some phone tell the rest.
  if (phoneHigh.length || phoneWide.length) {
    const sides = [...own.keys(), ...middle.keys()].map(apart);
    const likely = ([w, h]: Pair) => sides.some((s) => (phoneHigh.length ? s[0] === w : s[1] === h));
    const fit = phones
      .filter(([w, h]) => (!phoneHigh.length || phoneHigh.includes(h)) && (!phoneWide.length || phoneWide.includes(w)))
      .sort((a, b) => +likely(b) - +likely(a) || b[0] * b[1] - a[0] * a[1]);
    if (fit[0])
      return { how: fit.length === 1 || likely(fit[0]) ? 'own' : 'unsure', sizes: list(fit.map((p) => p.join('x'))) };
  }
  // Games often draw a row more than the screen has, or a few less: 176x205 is a phone of 176x204.
  const near = [...own]
    .filter(([, v]) => v.some((x) => x !== BUFFER))
    .map(([k]) => close(apart(k)))
    .filter((p) => p !== undefined)
    .sort((p, q) => q[0] * q[1] - p[0] * p[1])[0];
  if (near) return { how: full ? 'any' : 'own', sizes: list([near.join('x')]) };
  // A picture in the middle of a screen that is otherwise filled was made for a phone's whole screen.
  const title = [...middle.keys()]
    .filter((k) => known.has(k) || k === '176x144')
    .map((k) => (k === '176x144' ? '176x208' : k))
    .sort((a, b) => apart(b)[0] - apart(a)[0])[0];
  if (full) return { how: 'any', sizes: list([title ?? (guess || '240x320')]) };
  if (title) return { how: 'own', sizes: list([title, guess]) };
  // Nothing drawn tells. What stays empty on a larger screen may.
  const [w, h] = reach(o, ODD[0], most);
  const exact = w && h ? close([w, h]) : undefined;
  if (exact) return { how: 'own', sizes: list([exact.join('x'), guess]) };
  const side = w < ODD[0][0] ? USUAL.find((p) => Math.abs(p[0] - w) <= 3) : undefined;
  return { how: 'unsure', sizes: list([side?.join('x'), guess, '240x320', '176x208', '128x128']) };
}

/** The same moment of the game at each size, the one with most to see or the one at `at`: [{ size, at, px }] with BGRA bytes. */
export function shots(o: Subject, sizes: Pair[], { most = 1500, at }: { most?: number; at?: number } = {}): Still[] {
  const films = sizes.map(([w, h]) => {
    const film: [when: number, px: Bytes][] = [];
    run(o, [w, h], 'a', most, (m, when) => film.push([when, m.pixels()])).close();
    return film.map(([when, px]) => ({ at: when, px, rate: rate(px, w) }));
  });
  const n = Math.min(...films.map((f) => f.length));
  let best = Math.max(0, n - 1);
  let top = -1;
  for (let i = 0; i < n; i++) {
    const r = films.reduce((s, f) => s + (f[i]?.rate ?? 0), 0);
    if (r > top) {
      top = r;
      best = i;
    }
  }
  if (at) best = Math.min(n - 1, (films[0]?.findIndex((f) => f.at >= at) ?? -1) + 1 || n) - 1;
  return sizes.map((size, i) => ({ size, at: films[i]?.[best]?.at, px: films[i]?.[best]?.px ?? null }));
}
