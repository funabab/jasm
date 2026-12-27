// Finds the moment of a game most worth showing on its sign, for any game from any source: runs it
// out of sight, as fast as the machine goes, watches what it does and presses on where it waits.
// See finder.ts for what is asked and what comes back.
//
// It steps the game exactly as opening.ts `play` does (same clock, same portions, a press always
// at a moment the clock reaches by itself), so the presses it notes, replayed by the player as an
// opening, bring the game to the very same picture.
import { load, Machine } from '../machine/machine.ts';
import type { Bytes, Snapshot } from '../machine/machine.ts';
import type { Best, FinderJob, FinderResult } from '../messages.ts';
import { way, rate, DAWN, WORK, TURNS, STEP, TAP } from '../discovery/game-opening.ts';
import { textOf } from '../../shared/errors.ts';
import { shape, spin } from '../player/rotation.ts';

const LOOK = 100; // ms of the phone's time between looks at the screen
const STILL = 1000; // standing still this long without a key: it waits for one
const MOVING = 2000; // moving over a large part of the screen this long without a key: play, or an intro
const AFTER = 1500; // how long a press may take to change the screen
const MORE = 2000; // after play is found, how much longer to look for a better moment of it
const LIMIT = 4000;
const PHONE = 60000; // real and phone time for one game
const FIRE = -5;
const LEFT = -6;
const RIGHT = -7;
const DOWN = -2;
const FIVE = 53;
const WEST = -3;
const EAST = -4;
const TRIES = [[FIRE], [LEFT], [RIGHT], [FIVE], [DOWN, FIRE]];
const WORTH: Record<Best['kind'], number> = { play: 3, moving: 2, still: 1.5, title: 1 };
/** A picture that stands still must have this much in it to be a title rather than text or nothing. */
const RICH = 0.3;
/** Whether a screen is a page of text: few colours, or one colour under most of it. */
function texty(px: Bytes): boolean {
  const a = new Uint32Array(px.buffer, px.byteOffset, px.length >> 2);
  const n = new Map<number, number>();
  for (let i = 0; i < a.length; i += 5) n.set(a[i]!, (n.get(a[i]!) ?? 0) + 1);
  return n.size < 16 || (Math.max(...n.values()) * 5) / a.length > 0.7;
}
/** Whether there is anything to see: not one colour over nearly all of it, not only a few colours. */
function something(px: Bytes): boolean {
  const a = new Uint32Array(px.buffer, px.byteOffset, px.length >> 2);
  const n = new Map<number, number>();
  for (let i = 0; i < a.length; i += 5) n.set(a[i]!, (n.get(a[i]!) ?? 0) + 1);
  return (Math.max(...n.values()) * 5) / a.length < 0.88 && n.size >= 6;
}
/** The colour of the pixel at byte `i`, coarsely: 0 to 63. */
const hue = (px: Bytes, i: number) => (px[i]! >> 6) | ((px[i + 1]! >> 6) << 2) | ((px[i + 2]! >> 6) << 4);
const COLS = 12;
const ROWS = 16;

/** The screen in cells: a value per cell from a few of its pixels, to see what changed. */
function cells(px: Bytes, w: number, h: number): Uint32Array {
  const a = new Uint32Array(px.buffer, px.byteOffset, px.length >> 2);
  const out = new Uint32Array(COLS * ROWS);
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++) {
      let v = 2166136261;
      for (let j = 0; j < 4; j++)
        for (let i = 0; i < 4; i++) {
          const x = Math.floor(((c + (i + 0.5) / 4) * w) / COLS);
          const y = Math.floor(((r + (j + 0.5) / 4) * h) / ROWS);
          v = Math.imul(v ^ a[y * w + x]!, 16777619);
        }
      out[r * COLS + c] = v >>> 0;
    }
  return out;
}
const differ = (a: Uint32Array, b: Uint32Array) => {
  let n = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++;
  return n / a.length;
};
/** How far a screen is from a still picture or from every frame of a loop: the nearest one counts. */
const away = (now: Uint32Array, here: Uint32Array[]) => Math.min(...here.map((h) => differ(now, h)));
const whole = (c: Uint32Array) => {
  let v = 2166136261;
  for (let i = 0; i < c.length; i++) v = Math.imul(v ^ c[i]!, 16777619);
  return v >>> 0;
};
/** A name for a screen that stays the same through blinking: its steady cells, coarsely. */
function sign(px: Bytes, w: number, h: number, unsteady: Uint8Array): string {
  let s = '';
  for (let r = 0; r < ROWS; r += 2)
    for (let c = 0; c < COLS; c += 2) {
      if (unsteady[r * COLS + c]) {
        s += '_';
        continue;
      }
      const i = (Math.floor(((r + 0.5) * h) / ROWS) * w + Math.floor(((c + 0.5) * w) / COLS)) * 4;
      s += hue(px, i).toString(36);
    }
  return s;
}

/** A press as it is noted: when, and which key, or `d-4` and `u-4` for one that was held. */
type Noted = [at: number, key: number | string];
/** A run at one moment, to go back to. */
interface Point {
  s: Snapshot;
  now: number;
  path: Noted[];
  lastKey: number;
}
class Run {
  m: Machine;
  now = 0;
  due: [at: number, code: number, down: boolean][] = [];
  path: Noted[] = [];
  lastKey = -1e9;
  /** How it was over: whether the game ended, and its fault. */
  why: [ended: boolean, fault: string] = [false, ''];
  private readonly px: Bytes;
  constructor(m: Machine) {
    this.m = m;
    this.px = new Uint8Array(m.size);
  }
  /** Taps the keys one after another, from now: noted, so that they replay. */
  press(codes: number[], note = true): void {
    let t = this.now;
    for (const c of codes) {
      this.due.push([t, c, true], [t + TAP, c, false]);
      if (note) this.path.push([t, c]);
      t += 300;
    }
    this.due.sort((a, b) => a[0] - b[0]);
    this.lastKey = t - 300;
  }
  /** Runs `ms` of the phone's time, calling `look()` every LOOK ms; stops early when it answers true. */
  go(ms: number, look?: () => boolean): 'over' | 'stop' | 'time' {
    const m = this.m;
    const end = this.now + ms;
    let next = this.now + LOOK;
    while (this.now < end) {
      for (let p; (p = this.due[0]) && p[0] <= this.now;) {
        this.due.shift();
        m.key(p[1], p[2]);
      }
      let wait = 0;
      for (let i = 0; i < TURNS && wait <= 0; i++) wait = m.advance(DAWN + this.now, WORK);
      // A game with nothing to do until a key comes waits for ever: it is looked at twice a second.
      this.now = Math.min(this.due[0]?.[0] ?? Infinity, this.now + (wait > 2000 ? LOOK : Math.max(STEP, wait)));
      m.audio();
      if (this.now >= next) {
        next = this.now + LOOK;
        if (m.ended || m.fault) {
          this.why = [m.ended, m.fault];
          return 'over';
        }
        if (look?.()) return 'stop';
      }
    }
    return 'time';
  }
  screen(): Bytes {
    return this.m.pixels(this.px);
  }
  keep(): Point {
    return { s: this.m.snapshot(), now: this.now, path: this.path.slice(), lastKey: this.lastKey };
  }
  back(k: Point): void {
    this.m = Machine.restore(k.s);
    this.now = k.now;
    this.path = k.path.slice();
    this.lastKey = k.lastKey;
    this.due = [];
  }
}

/** The colours of a screen, coarsely: to tell another screen from the same one moving on. */
function colours(px: Bytes): Float32Array {
  const h = new Float32Array(64);
  let n = 0;
  for (let i = 0; i < px.length; i += 4 * 7) {
    h[hue(px, i)]!++;
    n++;
  }
  return h.map((v) => v / n);
}
const apart = (a: Float32Array, b: Float32Array) => a.reduce((s, v, i) => s + Math.abs(v - b[i]!), 0) / 2;

/** The best moment so far. */
interface Offer {
  kind: Best['kind'];
  rate: number;
  until: number;
  path: Noted[];
  px: Bytes;
}
/** One look at the screen: which cells changed since the last, how much of it, and what it was. */
interface Glance {
  t: number;
  changed: Uint8Array;
  frac: number;
  full: number;
  now: Uint32Array;
}
/** A screen that stands still: how to get back to it, how many of the TRIES were made on it, and its frames. */
interface Place {
  kind: 'menu' | 'title' | 'still' | 'text';
  k: Point;
  tried: number;
  r: number;
  here: Uint32Array[];
}
type Log = NonNullable<FinderResult['log']>;
interface Found {
  best: Offer | null;
  log: Log;
  ms: number;
  open: number;
  phone: number;
  fault: string;
  seen: { t: number; kind: string; px: Bytes }[];
}
function find(o: FinderJob, useNote = true): Found {
  const t0 = performance.now();
  const W = o.width;
  const H = o.height;
  const attrs = (o.attrs ? o.attrs.replace(/\s*$/, '\n') : '') + '@microedition.locale: en-US\n';
  const run = new Run(new Machine({ jar: o.jar, attrs, width: W, height: H, now: DAWN }));
  const opened = performance.now();
  const log: Log = [];
  const seen: Found['seen'] = [];
  const screens = new Map<string, Place>();
  let best: Offer | null = null;
  let pressed = false;
  let left = false;
  let introTries = 0;
  let last: Place | null = null;
  let passed = 0;
  const tooLong = () => performance.now() - opened > LIMIT || run.now > PHONE;
  const offer = (kind: Best['kind'], r: number, px: Bytes) => {
    if (run.now - run.lastKey < 300) return;
    if (kind !== 'title' && kind !== 'still' && (!something(px) || texty(px))) return; // a loading bar, a page of text
    if (!best || WORTH[kind] > WORTH[best.kind] || (WORTH[kind] === WORTH[best.kind] && r > best.rate * 1.08))
      best = { kind, rate: r, until: run.now, path: run.path.slice(), px: px.slice() };
  };
  /**
   * Whether OK takes this screen somewhere else: a second run from here, with OK and without, and
   * their colours compared after a second. A menu or a question turns into another screen; play,
   * with OK pressed, is still itself. Answers with the run left as it was before.
   */
  const leads = (keys = [FIRE, LEFT, RIGHT]) => {
    const k = run.keep();
    run.go(2000);
    const a = run.screen().slice();
    const ac = cells(a, W, H);
    const aa = colours(a);
    let most = -1;
    // The game runs the same every time: if OK changed nothing at all, it is not the key here.
    for (const key of keys) {
      run.back(k);
      run.press([key], false);
      run.go(2000);
      const b = run.screen();
      if (differ(cells(b, W, H), ac) === 0) continue;
      most = apart(aa, colours(b));
      break;
    }
    run.back(k);
    return most; // -1: no key changes anything, which play would not do
  };
  // A machine-made note from the catalogue is a first try: its presses come first, then the same judgement.
  if (o.still && useNote) {
    const w = way(o.still);
    // Presses that come late in it are left out; each kept press is let go of, as in the replay.
    // A tap is noted as a tap, a held key as its own down and up.
    const held = new Set<number>();
    for (const word of w.keys.split(' ').filter(Boolean)) {
      const [at = '', k = ''] = word.split(':');
      const t = +at;
      const c = +k.replace(/^[du]/, '');
      if (k[0] === 'u') {
        if (held.delete(c)) {
          run.due.push([t, c, false]);
          run.path.push([t, k]);
        }
        continue;
      }
      if (t > w.until - 300) continue;
      run.due.push([t, c, true]);
      run.path.push([t, k]);
      run.lastKey = t;
      if (k[0] === 'd') held.add(c);
      else run.due.push([t + TAP, c, false]);
    }
    run.due.sort((a, b) => a[0] - b[0]);
    run.go(w.until);
    if (run.due.length) run.go(100);
    pressed = run.path.length > 0;
    log.push(['note', run.now]);
  }
  let hist: Glance[] = [];
  let prev = cells(run.screen(), W, H);
  let began = run.now; // when `hist` began
  const fresh = () => {
    hist = [];
    began = run.now;
    prev = cells(run.screen(), W, H);
  };
  while (!tooLong()) {
    // Watch without a key until the screen stands still, or moves for long enough.
    const out: { found: 'play' | 'moving' | null } = { found: null };
    const result = run.go(PHONE, () => {
      const px = run.screen();
      const now = cells(px, W, H);
      const changed = new Uint8Array(now.length);
      let n = 0;
      for (let i = 0; i < now.length; i++)
        if (now[i] !== prev[i]) {
          changed[i] = 1;
          n++;
        }
      prev = now;
      hist.push({ t: run.now, changed, frac: n / now.length, full: whole(now), now });
      for (let x; (x = hist[0]) && x.t < run.now - MOVING;) hist.shift();
      const since = run.now - Math.max(run.lastKey, began);
      const span = (ms: number) => hist.filter((x) => x.t > run.now - ms);
      const union = (list: Glance[]) => {
        const u = new Uint8Array(now.length);
        for (const x of list) for (let i = 0; i < u.length; i++) u[i]! |= x.changed[i]!;
        return u;
      };
      const share = (u: Uint8Array) => u.reduce((a, b) => a + b, 0) / u.length;
      if (since >= STILL) {
        const still = span(STILL);
        if (still.every((x) => x.frac <= 0.08) && share(union(still)) <= 0.12) return true;
        // A few frames over and over (flames behind a question, a blinking title) is standing still too.
        const loop = span(STILL * 1.5);
        if (since >= STILL * 1.5 && loop.length >= 8 && new Set(loop.map((x) => x.full)).size <= loop.length * 0.4)
          return true;
      }
      if (since >= MOVING) {
        const all = span(MOVING);
        if (share(union(all)) >= 0.12 && all.filter((x) => x.frac > 0.01).length >= all.length * 0.6) {
          out.found = pressed ? 'play' : 'moving';
          return true;
        }
      }
      return tooLong();
    });
    let { found } = out;
    if (found) {
      // Moving after a key: play, unless OK turns it into another screen (an animated menu, a
      // question over flames, a list of high scores). Then it is pressed on like a menu.
      if (found === 'play') {
        const d = leads();
        log.push(['leads', run.now, +d.toFixed(2)]);
        // Twice is enough: some games answer OK in play with something else too (a pause, a page).
        if (d > 0.25 && (passed < 2 || texty(run.screen()))) {
          passed++;
          log.push(['menu~', run.now, +d.toFixed(2)]);
          run.press([FIRE]);
          left = true;
          fresh();
          continue;
        }
        if (d < 0) found = 'moving';
      }
      log.push([found, run.now]);
      // Going on a little, keeping the best moment of it.
      const from = run.now;
      const kind = found;
      offer(kind, rate(run.screen(), W), run.screen());
      run.go(MORE, () => {
        if ((run.now - from) % 300 < LOOK) offer(kind, rate(run.screen(), W), run.screen());
        return tooLong();
      });
      if (found === 'play') break;
      // An intro or a moving title is kept; then a key, to see whether play lies behind it.
      const keys = TRIES[introTries++];
      if (!keys) break;
      run.press(keys);
      pressed = true;
      log.push(['key', run.now, keys.join('+')]);
      fresh();
      continue;
    }
    if (result === 'over') {
      log.push(['over', run.now, ...run.why]);
      // A press that ends the game is taken back; with nothing to go back to, the note is let go.
      if (last && last.tried < TRIES.length) {
        run.back(last.k);
        fresh();
      } else if (useNote && o.still && !screens.size) return find(o, false);
      else break;
    }
    if (result === 'time' || tooLong()) {
      log.push(['end', result, run.now, Math.round(performance.now() - opened)]);
      break;
    }
    // It stands still: what is it, and what moves it on?
    let screen: Place | null | undefined = result === 'over' ? last : null;
    const px = run.screen().slice();
    const now0 = cells(px, W, H);
    const here: Uint32Array[] = screen?.here ?? [
      now0,
      ...new Map(hist.slice(-15).map((x): [number, Uint32Array] => [x.full, x.now])).values(),
    ];
    const name = screen ? '' : sign(px, W, H, union0(hist, now0.length));
    screen ??= screens.get(name);
    if (!screen) {
      const k = run.keep();
      const r = rate(px, W);
      /** What a key moves here, in half a second: how much of the screen, and whether only a small patch. */
      const moves = (key: number | null) => {
        if (key) run.press([key], false);
        run.go(500);
        const after = cells(run.screen(), W, H);
        const c = away(after, here);
        run.back(k);
        let x0 = COLS;
        let x1 = -1;
        let y0 = ROWS;
        let y1 = -1;
        for (let i = 0; i < after.length; i++)
          if (here.every((h) => h[i] !== after[i])) {
            const x = i % COLS;
            const y = (i / COLS) | 0;
            x0 = Math.min(x0, x);
            x1 = Math.max(x1, x);
            y0 = Math.min(y0, y);
            y1 = Math.max(y1, y);
          }
        return { c, after, patch: x1 >= 0 && x1 - x0 < 3 && y1 - y0 < 3 };
      };
      // Where down moved something: a wide highlight is a menu's; a small patch is a cursor or a
      // piece in play that waits for the player (a puzzle, a board), once a menu has been left
      // behind. So is a small change that left and right make too, which the cursor of a list does
      // not, so long as OK does not turn it into another screen.
      const { c, patch, after: down } = moves(DOWN);
      let kind: Place['kind'] = c > 0.01 && c <= 0.35 ? 'menu' : r >= RICH ? 'title' : 'text';
      if (kind === 'menu' && patch && left && r >= 0.15 && leads() <= 0.25) kind = 'still';
      else if (kind === 'menu' && c <= 0.1) {
        // Against the same half second without a key: text that writes itself out moves anyway.
        const none = moves(null).after;
        const small = (after: Uint32Array) => {
          const d = differ(after, none);
          return d > 0 && d <= 0.1;
        };
        if (small(down) && [WEST, EAST].some((key) => small(moves(key).after)) && leads([FIRE]) <= 0.25) kind = 'still';
      }
      screen = { kind, k, tried: 0, r, here };
      screens.set(name, screen);
      log.push([kind, run.now, +r.toFixed(2), +c.toFixed(2)]);
      if (o.debug) seen.push({ t: run.now, kind, px: px.slice() });
      if (kind === 'title' || kind === 'still') offer(kind, r, px);
    }
    last = screen;
    // Press on: what led nowhere here before is not tried again.
    let moved = false;
    for (let keys; !moved && (keys = TRIES[screen.tried]) && !tooLong();) {
      screen.tried++;
      run.press(keys);
      const r = run.go(AFTER + 300 * (keys.length - 1), () => away(cells(run.screen(), W, H), here) > 0.1);
      if (r === 'stop') {
        moved = true;
        pressed = true;
        if (screen.kind === 'menu') left = true;
        log.push(['key', run.now, keys.join('+')]);
      } else if (r === 'over') run.back(screen.k);
    }
    // Nothing moves it on: it may be loading. Watch on; the limits end it.
    if (!moved) log.push(['wait', run.now]);
    else passed = 0;
    fresh();
  }
  const fault = run.m.fault;
  run.m.close();
  return {
    best,
    log,
    ms: Math.round(performance.now() - t0),
    open: Math.round(opened - t0),
    phone: run.now,
    fault,
    seen,
  };
}
function union0(hist: Glance[], n: number): Uint8Array {
  const u = new Uint8Array(n);
  for (const x of hist.slice(-Math.ceil(STILL / LOOK))) for (let i = 0; i < n; i++) u[i]! |= x.changed[i]!;
  return u;
}

const say = (r: FinderResult) => postMessage(r);
onmessage = async ({ data: o }: MessageEvent<FinderJob>) => {
  try {
    if (o.core) await load(o.core);
    const { best, log, ms, open, phone, fault, seen } = find(o);
    const { turn = '' } = o;
    const picture = (px: Bytes) => {
      for (let i = 0; i < px.length; i += 4) {
        const b = px[i]!;
        px[i] = px[i + 2]!;
        px[i + 2] = b;
        px[i + 3] = 255;
      }
      const size = shape(turn, o.width, o.height);
      const c = new OffscreenCanvas(...size);
      if (turn) px = spin(turn, px, o.width, o.height);
      c.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(px.buffer), ...size), 0, 0);
      return c.convertToBlob({ type: 'image/png' });
    };
    const png = best ? await picture(best.px) : null;
    const screens = o.debug
      ? await Promise.all(seen.map(async (x) => ({ t: x.t, kind: x.kind, png: await picture(x.px) })))
      : undefined;
    say({
      note: best && {
        kind: best.kind,
        until: best.until,
        keys: best.path.map(([t, c]) => `${t}:${c}`).join(' '),
        rate: +best.rate.toFixed(3),
      },
      png,
      log,
      ms,
      open,
      phone,
      fault,
      screens,
    });
  } catch (e) {
    say({ error: textOf(e) });
  }
};
