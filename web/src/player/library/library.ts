// The library: one game at a time in the middle of the dark, playing by itself, its neighbours
// beside it in dim grey dots. Below it, always in the same place, its name and three keys. The bar
// at the top (trail.ts) is the map of the whole shelf. The game itself runs in the same page (play.ts).
import { painted, signSize, RAMP, BAYER } from './covers.ts';
import { dissolve, addHoverWipe } from '../../shared/dither.ts';
import { getContext2d } from '../../shared/canvas.ts';
import { turnedSize } from '../../emulator/player/rotation.ts';
import type { Pair } from '../../emulator/player/rotation.ts';
import { parseSize } from '../../emulator/discovery/phone-screen-sizes.ts';
import { errorKind } from '../../shared/errors.ts';
import { glow } from './cover-glow.ts';
import { trail } from './shelf-map.ts';
import type { Mark, Section as Stretch } from './shelf-map.ts';
import { isAll, panels } from './panels.ts';
import type { Placed } from './panels.ts';
import * as E from '../emulator.ts';
import type { Live, Stage } from '../emulator.ts';
import { $, $$, findElement, getElementOf } from '../../shared/dom.ts';
import { h, targetOf, setIcons, formatAge, transitionEnd, sleep } from '../../shared/elements.ts';
import { reducedMotion } from '../../shared/media-queries.ts';
import * as play from '../game/game-view.ts';
import { take } from '../file-handover.ts';
import { keep } from '../install.ts';
import { pad as answer, ask, asking } from '../interface/dialog.ts';
import { setController } from '../../shared/button-marks.ts';
import { steer, steering, focus, push, way } from '../interface/focus-navigation.ts';
import { short } from '../error-messages.ts';
import { readItem, writeItem, localStore, sessionStore } from '../../emulator/storage/web-storage.ts';
import { isNumber, isRecord, isString, isStringList, oneOf, recordOf } from '../../shared/guards.ts';

/** A game on the shelf. One that was played here has the time, and a picture of where it was left. */
type Held = E.Game & Partial<Pick<E.Seen, 'last' | 'thumb'>>;
type Shown = Held | E.Pending;
/** What a filter puts on the shelf: the games, the visitor's `own` before them, and `maker` if that is what it is about. */
export interface Filter {
  name: string;
  games: E.Shelf | Held[];
  own?: Held[];
  maker?: boolean;
}
/** The letters of games that begin at `from`. */
type Marking = (from: number) => Mark[];
/** A place on the shelf: a game, by whatever is known of it, and the section it stands in. */
export interface At {
  id?: string;
  nth?: number;
  title?: string;
  section?: string;
}
interface Section extends Stretch {
  games: E.Shelf | Held[];
}
type Timer = ReturnType<typeof setTimeout>;

setIcons($('#play'));
for (const b of $$('[data-wipe]')) addHoverWipe(b);
const params = new URLSearchParams(location.search);
const forced = import.meta.env.DEV && params.get('state'); // ?state=failed, while developing: see one state without the game
const main = $('#library');
const shelfEl = $('#shelf');
export const prefs = { live: readItem(localStore, 'jasm.prefs', isRecord)?.live !== false };
export const keepPrefs = (): void => {
  writeItem(localStore, 'jasm.prefs', prefs);
  unsettle();
  settle();
};
const lively = () => prefs.live && params.get('live') !== '0'; // ?live=0: as if previews were off
const said = (t: string) => {
  $('#said').textContent = '';
  setTimeout(() => {
    $('#said').textContent = t;
  }, 30);
};

// ---------------------------------------------------------------- the games
export let own: E.Game[] = [];
export let placed: Placed[] = [];
export let popular: Held[] = [];
export let recents: Held[] = [];
let here: Held[] = []; // without a connection: the games that can be played all the same
/** Reads every place games come from. The site's list only comes page by page; what the visitor added is here as a whole. */
export async function gather(whole = true): Promise<void> {
  const list = (await E.places()).filter((p) => whole || p.fixed);
  placed = await Promise.all(list.map(async (p) => ({ place: p, ...(await E.gamesOf(p)) })));
  own = E.sort(placed.flatMap((p) => (isAll(p.games) ? p.games : [])));
}

// ---------------------------------------------------------------- the shelf
// Recent games, the popular ten, the visitor's own and every game by name stand on one shelf, one
// after the other, and before them, without a connection, those that are in this browser; a
// filter (a maker, a source) puts its own games there instead. The shelf is a ring: left of the
// first game is the last. `target` and `cam` count on for ever, `at` brings them back.
// The games of a section are an array, or stand for the site's list: then those the visitor comes
// near are fetched, and until they are here a game is `pending`.
let count = 0;
let sections: Section[] = [];
let filter: Filter | null = null;
let cam = 0;
let target = 0;
const n = () => count;
const mod = (i: number) => ((i % n()) + n()) % n();
export const sectionOf = (i = target): Section | undefined => sections.find((s) => mod(i) >= s.from && mod(i) < s.to);
const at = (i: number): Shown | null => {
  const s = count ? sectionOf(i) : undefined;
  return s?.games.at(mod(i) - s.from) ?? null;
};
const letters = (from: number, games: (Shown | undefined)[]) => {
  const out: Mark[] = [];
  games.forEach((g, k) => {
    const l = E.initial({ title: g?.title ?? '' });
    if (out.at(-1)?.label !== l) out.push({ i: from + k, label: l });
  });
  return out;
};
/** Where a game stands in a section, or -1. */
const placeIn = ({ games }: Section, { id, nth, title }: At) =>
  isAll(games)
    ? games.findIndex((g) => g.id === id)
    : (games.indexOf?.({ id: id ?? '', position: nth, title: title ?? '' }) ?? -1);
/** Fills the shelf. `want` is a filter, `onto` the game to stand at, in that section if it is there. */
export function shelf(want: Filter | null = null, onto: At = {}): void {
  filter = want;
  sections = [];
  count = 0;
  const add = (title: string, games: Section['games'], marks?: Marking | false) => {
    if (!games.length) return;
    const from = count;
    count += games.length;
    sections.push({
      name: title,
      games,
      from,
      to: count,
      letters: !!marks,
      marks: marks
        ? marks(from)
        : Array.from({ length: games.length }, (_, k) => ({ i: from + k, label: games.at(k)?.title })),
    });
  };
  const byLetter = (games: Section['games']): Marking | false =>
    games.length > 40 &&
    ((from) =>
      letters(
        from,
        Array.from({ length: games.length }, (_, k) => games.at(k)),
      ));
  if (!filter) {
    add('Downloaded', here);
    add('Recent', recents.slice(0, 12));
    add('Popular', popular);
    add('Added', own, byLetter(own));
    add('All games', E.list, (from) => E.list.letters.map(([label, k]) => ({ i: from + k, label })));
  } else {
    if (filter.own?.length) add('Added', filter.own, byLetter(filter.own));
    add(filter.name, filter.games, byLetter(filter.games));
  }
  const find = (s: Section) => {
    const k = placeIn(s, onto);
    return k < 0 ? -1 : s.from + k;
  };
  const known = !!onto.id || onto.nth !== undefined;
  const inSection = known ? sections.find((s) => s.name === onto.section) : undefined;
  let i = inSection ? find(inSection) : -1;
  if (i < 0 && known) for (const s of [...sections].reverse()) if (i < 0) i = find(s);
  if (i < 0) i = 0;
  unsettle();
  for (const L of boards.values()) L.el.remove();
  boards.clear();
  cam = target = i;
  map.set(sections, filter?.name);
  name();
  place();
  need();
  settle();
}
export const current = (): At => {
  const g = at(target);
  return { id: g && !g.pending ? g.id : undefined, nth: g?.position, section: sectionOf()?.name };
};
/** Every game by name, at the game that is in focus now. One from another part of the shelf is looked up by its address first. */
export async function all(
  g: Partial<Pick<E.Game, 'id' | 'position' | 'source' | 'slug'>> | null = at(target),
): Promise<void> {
  const nth =
    g?.position ??
    (g?.source?.kind === 'catalog' ? (await E.list.findBySlug(g.slug).catch(() => null))?.position : undefined);
  shelf(null, { id: g?.id, nth, section: 'All games' });
}
/** The games of one maker, those the visitor added first. */
export async function made(maker: string | undefined, g?: At): Promise<void> {
  const title = maker || 'Unknown maker';
  try {
    const games = await E.list.byMaker(maker ?? '');
    shelf(
      {
        maker: true,
        name: title,
        games,
        own: own.filter((x) => (x.maker ?? '') === (maker ?? '')),
      },
      g,
    );
  } catch (e) {
    missing(e);
  }
}
/** To a game of the list by its number there. */
export function toGame(nth: number): void {
  const s = !filter && sections.find((x) => x.games === E.list);
  if (s) jump(s.from + nth);
  else shelf(null, { nth, section: 'All games' });
}
const indexOf = (id: string) => {
  for (const s of [...sections].reverse()) {
    const k = placeIn(s, { id });
    if (k >= 0) return s.from + k;
  }
  return -1;
};

/** Fetches the games round the one in focus, and lets them take the places kept for them. */
let needing: Timer | undefined;
function need() {
  clearTimeout(needing);
  needing = setTimeout(() => void bring(), 60);
}
async function bring() {
  const s = sectionOf();
  if (!s) return;
  // Of the whole list the next page comes well before it is reached; a maker's games stand on many pages.
  const far = s.games === E.list ? 30 : 4;
  const want = [0, -1, 1, 2, -2, 3, -3, -far, far].map((d) => target + d);
  const boards = want.map((i) => {
    const t = count ? sectionOf(i) : undefined;
    if (!t || isAll(t.games)) return undefined;
    return t.games.load?.(mod(i) - t.from).then(
      () => arrive(),
      (e: unknown) => {
        if (i === target && at(i)?.pending) missing(e);
      },
    );
  });
  const slow = setTimeout(() => {
    const g = at(target);
    if (g?.pending && !g.title) $('#sub').textContent = 'Loading the list of games…';
  }, 1500);
  for (const b of boards) await b;
  clearTimeout(slow);
}
function arrive() {
  let any = false;
  for (const L of boards.values()) {
    const g = L.g.pending && at(L.i);
    if (!g || g.pending) continue;
    any = true;
    fill(L, g);
    size(L);
    if (L.i === target) {
      name();
      settle();
    }
  }
  if (any) place();
}
function missing(e: unknown) {
  if (E.isOld(e)) trouble('There is a newer list of games.', 'Load it', () => location.reload());
  else
    trouble(
      errorKind(e) === 'offline' || !navigator.onLine ? 'No connection.' : 'The list of games could not be loaded.',
      'Try again',
      () => {
        name();
        need();
        settle();
      },
    );
}

// ---------------------------------------------------------------- the view
type Four = readonly [number, number, number, number];
const SIZE: Four = [1, 0.6, 0.42, 0.3];
const GAIN: Four = [0.62, 0.62, 0.4, 0.26];
const CELL = 3;
interface View {
  W: number;
  tall: boolean;
  flat: boolean;
  /** Dots of the display to a pixel of the page. */
  r: number;
  /** The height of the game in the middle, how wide it may be at most, and where its middle is. */
  box: number;
  most: number;
  x: number;
  y: number;
  /** The room between two games, by how far they are from the middle, and how far the next one is from there. */
  gap: Four;
  step: number;
}
let view: View;
function measure() {
  const W = innerWidth;
  const H = innerHeight;
  const tall = H > W * 1.05;
  const flat = !tall && H < 500;
  const r = devicePixelRatio;
  main.classList.toggle('tall', tall);
  main.classList.toggle('flat', flat);
  const top = $('.top').offsetHeight;
  const now = $('.now').offsetHeight;
  let box: number;
  let x = W / 2;
  let y: number;
  if (flat) {
    box = H - top - 24;
    x = W * 0.3;
    y = top + 4 + box / 2;
  } else if (tall) {
    const room = H - top - now;
    box = Math.min((W * 0.82) / 0.75, room - 48, 760);
    y = top + room / 2;
  } else {
    box = Math.min(H * 0.58, H - top - now - 52, 820);
    // The game and its words are one block in the middle of what the bar leaves.
    const spare = H - top - box - 28 - now;
    y = top + spare / 2 + box / 2;
    $('.now').style.top = Math.round(y + box / 2 + 28) + 'px';
  }
  if (tall || flat) $('.now').style.top = '';
  // The room between two games, and how far that puts the next from the middle when both are three to four.
  // On a phone there is room for one: its neighbours wait just outside and come with the finger.
  const w = box * 0.75;
  const gap: Four = tall ? [(W - w) / 2 + 12, 24, 24, 24] : [box * 0.24, box * 0.1, box * 0.07, box * 0.07];
  const step = (w * SIZE[0]) / 2 + gap[0] + (w * SIZE[1]) / 2;
  view = { W, tall, flat, r, box, x, y, gap, step, most: tall ? W * 0.92 : box * 0.9 };
}
const lerp = (a: Four, d: number) => {
  const u = Math.min(3, Math.abs(d));
  const i = Math.min(2, Math.floor(u));
  const from = a[i] ?? 0;
  return from + ((a[i + 1] ?? 0) - from) * (u - i);
};

// ---------------------------------------------------------------- the games on it
interface Board {
  i: number;
  g: Shown;
  el: HTMLElement;
  cover: HTMLCanvasElement;
  photo: HTMLCanvasElement;
  screen: HTMLElement;
  grey: HTMLCanvasElement;
  load: HTMLElement;
  /** Its picture, once there is one. */
  pic: HTMLCanvasElement | null;
  /** For how far from the middle its grey dots were made, or -1. */
  level: number;
  state: Stage | null;
  /** Whether it is in front; not known before it is placed. */
  focus?: boolean;
  /** The size of the game's screen, and that of the board. */
  gw: number;
  gh: number;
  w: number;
  h: number;
  /** Half its width where it stands, and that place in the row. */
  half: number;
  x: number;
}
const boards = new Map<number, Board>();
const covers = new Map<string, HTMLCanvasElement>();
function cover(g: Shown): HTMLCanvasElement {
  const had = g.pending ? undefined : covers.get(g.id);
  if (had) return had;
  const c = document.createElement('canvas');
  if (!g.title) {
    c.width = 60;
    c.height = 80;
    const x = getContext2d(c);
    x.fillStyle = '#242424';
    x.fillRect(0, 0, 60, 80);
    return c;
  } // not even its name is here yet
  painted(g, c, ...signSize(g));
  if (g.pending) return c;
  covers.set(g.id, c);
  const [oldest] = covers.keys();
  if (covers.size > 40 && oldest !== undefined) covers.delete(oldest);
  return c;
}
/** Pixels at a scale that is not whole: squares of whole pixels first, then smoothed down to size. */
function squares(src: HTMLCanvasElement, into: HTMLCanvasElement, width: number) {
  const k = Math.max(1, Math.min(8, Math.ceil((width * view.r) / src.width)));
  into.width = src.width * k;
  into.height = src.height * k;
  const x = getContext2d(into);
  x.imageSmoothingEnabled = false;
  x.drawImage(src, 0, 0, into.width, into.height);
}
function board(i: number) {
  if (boards.has(i)) return;
  const g = at(i);
  if (!g) return;
  const L: Board = {
    i,
    g,
    el: h('div.board', {
      onclick: () => {
        if (dragged) return;
        if (i === target) void enter();
        else go(i);
      },
    }),
    cover: h('canvas'),
    photo: h('canvas.photo'),
    screen: h('div.screen'),
    grey: h('canvas.grey'),
    load: h('i.load'),
    pic: null,
    level: -1,
    state: null,
    gw: 0,
    gh: 0,
    w: 0,
    h: 0,
    half: 0,
    x: 0,
  };
  L.el.append(L.cover, L.photo, L.screen, L.grey, L.load);
  boards.set(i, L);
  fill(L, g);
  size(L);
  shelfEl.append(L.el);
}
function fill(L: Board, g: Shown) {
  L.g = g;
  L.gw = L.gh = 0;
  // A game for adults keeps its cover: nobody is shown a picture of it unasked.
  if (g.pending || g.adult) return;
  if (g.thumb) void show(L, g.thumb, true);
  else
    void E.known(g).then((blob) => {
      if (blob && boards.get(L.i) === L) void show(L, blob, true);
    });
}
/** Every shape of screen fits in the same box, so another shape moves nothing around it. */
const USUAL: Pair = [240, 320];
function size(L: Board, gw?: number, gh?: number) {
  if (gw && gh) {
    L.gw = gw;
    L.gh = gh;
  } else if (!L.gw) {
    const { turn = '', screen = '' }: Partial<E.Game> = L.g.pending ? {} : L.g;
    [L.gw, L.gh] = turnedSize(turn, ...(parseSize(screen) ?? USUAL));
  }
  const f = Math.min(view.box / L.gh, view.most / L.gw);
  const r = view.r;
  L.w = Math.round(L.gw * f * r) / r;
  L.h = Math.round(L.gh * f * r) / r;
  L.el.style.width = L.w + 'px';
  L.el.style.height = L.h + 'px';
  squares(cover(L.g), L.cover, L.w);
  if (L.pic) squares(L.pic, L.photo, L.w);
  L.level = -1;
}
/** Puts a picture of the game over its cover, dot by dot if the visitor sees it happen. */
async function show(L: Board, blob: Blob, now?: boolean, over?: boolean) {
  if (L.pic && !over) return;
  const bmp = await createImageBitmap(blob).catch(() => null);
  if (!bmp) return;
  const c = h('canvas', { width: bmp.width, height: bmp.height });
  getContext2d(c).drawImage(bmp, 0, 0);
  bmp.close();
  // A picture that is nearly black says less than the cover.
  const t = new OffscreenCanvas(12, 16).getContext('2d');
  if (!t) return;
  t.drawImage(c, 0, 0, 12, 16);
  const px = t.getImageData(0, 0, 12, 16).data;
  let light = 0;
  for (let i = 0; i < px.length; i += 4) light += px[i]! * 0.3 + px[i + 1]! * 0.59 + px[i + 2]! * 0.11;
  if (light / 192 < 22 && !over) return;
  L.pic = c;
  size(L, c.width, c.height);
  L.photo.classList.add('on');
  place();
  if (!now && L.i === target) await dissolve(L.photo, true, 520);
  if (L.i === target) light_();
}
/** The picture in grey dots of three pixels, for the size it has when it stands `level` places away. */
function greyed(L: Board, level: number) {
  if (L.level === level) return;
  L.level = level;
  const src = L.pic ?? cover(L.g);
  const small = SIZE[level] ?? 1;
  const gain = GAIN[level] ?? 1;
  const cols = Math.max(8, Math.round((L.w * small) / CELL));
  const rows = Math.max(8, Math.round((L.h * small) / CELL));
  const c = L.grey;
  c.width = cols;
  c.height = rows;
  const x = getContext2d(c, { willReadFrequently: true });
  x.imageSmoothingQuality = 'high';
  x.drawImage(src, 0, 0, cols, rows);
  const d = x.getImageData(0, 0, cols, rows);
  const a = d.data;
  for (let i = 0, j = 0; i < a.length; i += 4, j++) {
    const v = ((0.2126 * a[i]! + 0.7152 * a[i + 1]! + 0.0722 * a[i + 2]!) / 255) * gain;
    const t = (BAYER[((j / cols) & 3) * 4 + ((j % cols) & 3)]! + 0.5) / 16;
    a[i] = a[i + 1] = a[i + 2] = RAMP[Math.min(8, Math.floor(0.35 + v * 8 + t))]!;
    a[i + 3] = 255;
  }
  x.putImageData(d, 0, 0);
}

// ---------------------------------------------------------------- moving along
let timer: Timer | undefined;
/** A press on the shelf: where it began and where it is now, how fast it goes, and whether it moves the shelf. */
let drag: { x: number; cam: number; t: number; v: number; lx: number; on: boolean } | null = null;
let dragged = false;
let inside = false;
function place() {
  if (inside) return;
  const still = cam === target && !drag;
  const far = view.flat ? 0 : 3;
  for (let i = Math.floor(cam) - far; i <= Math.ceil(cam) + far; i++)
    if (Math.abs(i - cam) <= far + 0.5 && (n() > 6 || (i >= 0 && i < n()))) board(i);
  for (const [i, L] of boards)
    if (Math.abs(i - cam) > far + 0.6) {
      L.el.remove();
      boards.delete(i);
    }
  // From left to right, each as wide as it is, with the same room between them whatever their shapes;
  // then all moved so that the place of `cam` is in the middle.
  const row = [...boards].sort((a, b) => a[0] - b[0]);
  let x = 0;
  let last: Board | undefined;
  for (const [i, L] of row) {
    const w = (L.w * lerp(SIZE, i - cam)) / 2;
    if (last) x += last.half + lerp(view.gap, Math.max(0, Math.max(Math.abs(i - cam), Math.abs(i - 1 - cam)) - 1)) + w;
    L.half = w;
    L.x = x;
    last = L;
  }
  const a = boards.get(Math.floor(cam));
  const b = boards.get(Math.ceil(cam));
  const mid = a && b ? a.x + (b.x - a.x) * (cam - Math.floor(cam)) : ((a ?? b)?.x ?? 0);
  for (const [i, L] of row) {
    const d = i - cam;
    const u = Math.abs(d);
    const s = lerp(SIZE, d);
    const left = view.x + L.x - mid;
    L.el.style.transform = `translate(${Math.round(left - (L.w * s) / 2)}px,${Math.round(view.y - (L.h * s) / 2)}px) scale(${s})`;
    L.el.style.zIndex = String(u < 0.5 ? 11 : 9 - Math.round(u));
    const front = u < 0.5;
    if (still && u) greyed(L, Math.min(3, Math.round(u)));
    else if (L.level < 0) greyed(L, Math.max(1, Math.min(3, Math.round(u))));
    // In focus the grey goes and the colours come, dot by dot; the other way round behind it.
    if (front !== L.focus) {
      const first = L.focus === undefined;
      L.focus = front;
      L.el.classList.toggle('focus', front);
      dissolve(L.grey, !front, first ? 0 : 260);
    }
  }
}
function tick() {
  timer = undefined;
  const gap = target - cam;
  cam = reducedMotion.matches || Math.abs(gap) < 0.05 ? target : cam + gap * 0.42;
  place();
  if (cam !== target) timer = setTimeout(tick, 40);
  else settle();
}
export function go(t: number, quick?: boolean): void {
  if (n() <= 6) t = Math.max(0, Math.min(n() - 1, t));
  if (t === target && !quick) return;
  // A long way is mostly skipped: the last few games are seen coming.
  if (Math.abs(t - cam) > 5) {
    cam = t - Math.sign(t - cam) * 3;
    for (const [i, L] of boards)
      if (Math.abs(i - cam) > 3) {
        L.el.remove();
        boards.delete(i);
      }
  }
  if (quick) cam = t;
  target = t;
  leftAt = null;
  unsettle();
  name();
  need();
  if (!timer) timer = setTimeout(tick, 0);
}
/** To the game with this number on the shelf, round the ring the short way. */
export const jump = (i: number): void => {
  const base = target - mod(target);
  const ways = [i + base, i + base - n(), i + base + n()];
  go(n() > 6 ? ways.reduce((a, b) => (Math.abs(b - target) < Math.abs(a - target) ? b : a)) : i);
};
const letter = (dir: 1 | -1) => {
  const s = sectionOf();
  if (!s) return;
  const i = mod(target);
  const marks = s.letters ? s.marks : [];
  const k = marks.findLastIndex((m) => m.i <= i);
  const m = marks[k + (dir > 0 ? 1 : marks[k]?.i === i ? -1 : 0)];
  const to = m?.i ?? sections[(sections.indexOf(s) + dir + sections.length) % sections.length]?.from;
  if (to !== undefined) jump(to);
};

// ---------------------------------------------------------------- its name
const ruler = getContext2d(document.createElement('canvas'));
const prev = getElementOf(HTMLButtonElement, '#prev');
const next = getElementOf(HTMLButtonElement, '#next');
/** What a key to the game beside this one is called. */
const beside = (key: HTMLButtonElement, what: string, i: number) => {
  const title = !key.disabled && at(i)?.title;
  key.setAttribute('aria-label', `${what} game${title ? ': ' + title : ''}`);
};
function name() {
  const g = at(target);
  if (!g) return;
  const el = $('#name');
  const [large, middle, little] = view.tall ? [30, 25, 21] : view.flat ? [28, 23, 19] : [44, 36, 29];
  const room = view.flat ? view.W * 0.4 : Math.min(view.W - 40, 860);
  // One line, always as high: a long name is set smaller, and only the very long ones are cut.
  const s =
    [large, middle].find((v) => {
      ruler.font = `800 ${v}px ${getComputedStyle(el).fontFamily}`;
      return ruler.measureText(g.title ?? '').width * 0.97 <= room;
    }) ?? little;
  el.textContent = g.title ?? '\u00a0';
  el.style.fontSize = s + 'px'; // until its page is here it may have no name
  sub(g);
  $('#go').setAttribute('aria-label', g.title ? `Play ${g.title}` : 'Play');
  const end = n() <= 6;
  prev.disabled = end && target === 0;
  next.disabled = end && target === n() - 1;
  beside(prev, 'Previous', target - 1);
  beside(next, 'Next', target + 1);
  map.to(mod(target));
  writeItem(sessionStore, 'jasm.at', current());
}
function sub(g: Shown) {
  const maker = g.maker || 'Unknown maker';
  $('#sub').className = 'sub';
  if (!g.title) return $('#sub').replaceChildren();
  $('#sub').replaceChildren(
    ...[
      filter?.maker
        ? h('span', null, maker)
        : h(
            'button.maker',
            { type: 'button', 'aria-label': `All games by ${maker}`, onclick: () => made(g.maker, g) },
            maker,
          ),
      g.adult && h('span.adult', { title: 'For adults' }, '18+'),
      !g.pending && g.last && h('span', null, `Played ${formatAge(g.last)}`),
    ].filter((x) => x instanceof HTMLElement),
  );
}
function trouble(
  text: string,
  act: string | null = 'Try again',
  f = () => {
    name();
    unsettle();
    settle();
    $('#go').focus();
  },
) {
  $('#sub').className = 'sub bad';
  $('#sub').replaceChildren(
    h('span', null, text),
    ...(act ? [h('button.maker', { type: 'button', onclick: f }, act)] : []),
  );
}

// ---------------------------------------------------------------- the light, the pictures and the running game
const shine = glow(getElementOf(HTMLCanvasElement, '.glow'), () => {
  const L = boards.get(target);
  if (!L || inside) return null;
  const live = L.state === 'playing' && L.screen.querySelector('canvas');
  return {
    from: live || L.pic || cover(L.g),
    rect: L.el.getBoundingClientRect(),
    reach: view.tall ? 150 : view.gap[0],
    moving: !!live,
  };
});
const light_ = () => shine(!inside && cam === target);
let opening = false;
let resting: Timer | undefined;
let running: Live | null = null;
let slow: Timer | undefined;
const asked = new Map<number, AbortController>();
let leftAt: string | null = null;
function unsettle() {
  clearTimeout(resting);
  clearTimeout(slow);
  running?.close();
  running = null;
  for (const L of boards.values()) state(L, null);
  shine(false);
}
function settle() {
  clearTimeout(resting);
  light_();
  resting = setTimeout(() => {
    if (asking() || opening) {
      settle();
      return;
    } // nothing is fetched behind a question, or while a file is on its way in
    // First the picture of the game in focus, whose JAR the preview needs as well; only then its
    // neighbours', which would take their share of the line.
    const stood = target;
    const near = (view.tall ? [1, -1, 2] : [1, -1, 2, -2, 3]).map((d) => stood + d);
    for (const [i, c] of asked)
      if (i !== stood && !near.includes(i)) {
        c.abort();
        asked.delete(i);
      }
    const picture = async (i: number) => {
      const L = boards.get(i);
      if (!L || L.pic || L.g.pending || L.g.adult || asked.has(i)) return;
      const c = new AbortController();
      asked.set(i, c);
      await E.picture(L.g, c.signal)
        .then((blob) => {
          if (blob && boards.get(i) === L) void show(L, blob);
        })
        .catch(() => {})
        .finally(() => {
          if (asked.get(i) === c) asked.delete(i);
        });
    };
    void picture(stood).then(() => {
      if (target === stood && !inside) void near.map(picture);
    });
    const L = boards.get(target);
    if (!L || running || play.open()) return;
    if (forced && forced !== 'playing') {
      state(L, isStage(forced) ? forced : null, 0.55, params.has('offline') ? 'offline' : 'game-error');
      return;
    }
    // Just back from a game, it keeps the picture of where it was left.
    if (!lively() || L.g.pending || L.g.adult || L.g.id === leftAt) return;
    running = E.live(L.g, L.screen, (s, part, why) => {
      if (boards.get(target) !== L) return;
      if (s === 'playing' && running?.player) {
        size(L, ...running.player.shownSize);
        place();
      }
      state(L, s, part, why);
    });
  }, 380);
}
const isStage = oneOf<Stage>('fetching', 'starting', 'playing', 'still', 'failed');
/** fetching and starting: a line at the foot, only if there is no picture yet and it takes a while. */
function state(L: Board, s: Stage | null, part = 0, why?: E.Kind) {
  const was = L.state;
  L.state = s;
  if ((s === 'playing') !== (was === 'playing')) {
    L.el.classList.toggle('live', s === 'playing');
    dissolve(L.screen, s === 'playing', s === 'playing' ? 480 : 0);
  }
  const wait = s === 'fetching' || s === 'starting';
  if (!wait) L.el.classList.remove('slow');
  if (L.i !== target) return;
  if (wait && was !== 'fetching' && was !== 'starting') {
    clearTimeout(slow);
    slow = setTimeout(() => L.el.classList.add('slow'), forced ? 0 : 900);
  }
  if (!wait) {
    clearTimeout(slow);
    L.el.classList.remove('slow');
  }
  L.load.style.setProperty('--part', String(s === 'fetching' ? part * 0.8 : 0.8 + part * 0.2));
  L.el.classList.toggle('cut', s === 'failed');
  if (s === was) return;
  if (s === 'playing') {
    light_();
    said(`${L.g.title} is shown playing, without sound. Press Play to start it from the beginning.`);
  }
  if (s === 'failed') {
    shine(false);
    const [text, act] = short(why);
    if (act === 'reload') trouble(text, 'Load again', () => location.reload());
    else trouble(text, act && 'Try again');
    said($('#sub').textContent);
  }
}

// ---------------------------------------------------------------- into the game and back
let pushed = false;
/** The game's place on the game screen, as a transform of its board. */
const over = (L: Board, to: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>) => {
  const k = Math.min(to.width / L.w, to.height / L.h);
  return `translate(${to.left + to.width / 2 - (k * L.w) / 2}px,${to.top + to.height / 2 - (k * L.h) / 2}px) scale(${k})`;
};
/** Everything but the game goes or comes in dots. */
function rest(come: boolean, L?: Board) {
  for (const el of [$('.top'), $('.now')]) dissolve(el, come, come ? 420 : 260);
  for (const M of boards.values()) if (M !== L) dissolve(M.el, come, come ? 420 : 260);
}
async function fly(L: Board, css: string) {
  L.el.classList.add('flying');
  void L.el.offsetWidth;
  L.el.style.transform = css;
  await transitionEnd(L.el, reducedMotion.matches ? 0 : 380);
  L.el.classList.remove('flying');
}
/** Before a game for adults. Its name is all that tells, so it is said with care. */
const called = (g: E.Game) => g.slug ?? g.id; // whatever language it is in
const warned = new Set<string>(readItem(sessionStore, 'jasm.grown', isStringList));
/** Asked once for each game in a tab, wherever it is opened from: the shelf, the search, its own page or a link to it. */
async function grown(g: E.Game) {
  if (warned.has(called(g))) return true;
  const yes = await ask({
    title: `“${g.title}” is for adults`,
    text: ['It may show nudity or sexual content.', 'Go on only if you are 18 or older.'],
    yes: 'I am 18 or older',
    no: 'Back',
  });
  if (yes) {
    warned.add(called(g));
    writeItem(sessionStore, 'jasm.grown', [...warned]);
  }
  return yes;
}
let entering = false;
let leaving = false;
/** `again`: the browser's way forward leads to it, so its address is there already. */
async function enter(again?: boolean) {
  if (inside || entering) return;
  // Its page of the list may still be on the way, and the warning needs an answer.
  if (at(target)?.pending) {
    const t = target;
    const s = sectionOf();
    try {
      if (s && !isAll(s.games)) await s.games.load?.(mod(t) - s.from);
    } catch (e) {
      return missing(e);
    }
    arrive();
    if (t !== target || inside) return;
  }
  const chosen = at(target);
  if (!chosen || chosen.pending || (chosen.adult && !(await grown(chosen)))) return;
  if (cam !== target) {
    clearTimeout(timer);
    timer = undefined;
    cam = target;
    place();
  }
  const L = boards.get(target);
  const g = L?.g;
  if (!g || g.pending) return;
  entering = true;
  try {
    // whatever goes wrong on the way, the next press has to be heard
    // What it shows now goes along as a picture until the game has started: the preview, its picture or its cover.
    let poster: HTMLCanvasElement | undefined;
    const p = running?.player;
    if (p && L.state === 'playing') {
      const s = await Promise.race([p.request('screenshot'), sleep(300)]);
      if (s) {
        poster = E.frame(s);
        poster.className = 'shot';
        L.el.append(poster);
      }
    }
    poster ??= L.pic ?? cover(g);
    running?.close();
    running = null;
    clearTimeout(resting);
    clearTimeout(slow);
    L.el.classList.remove('slow');
    shine(false);
    const to = play.prepare(g, poster);
    inside = true;
    L.el.classList.add('chosen');
    rest(false, L);
    void play.start(g, forced);
    await fly(L, over(L, to));
    main.classList.add('inside');
    main.inert = true;
    if (!again) history.pushState({ play: g.id }, '', E.link(g));
    pushed = true;
    play.reveal();
  } finally {
    entering = false;
  }
}
/** The game that plays is another file now, for its language: it takes the old one's place on the shelf. Answers its cover. */
function turned(old: E.Game, now: E.Game) {
  const is = (g: Shown) => !g.pending && g.source.kind === 'catalog' && g.slug === old.slug;
  for (const list of new Set([popular, recents, ...sections.map((s) => s.games)]))
    if (isAll(list))
      list.forEach((g, i) => {
        if (is(g)) list[i] = now;
      });
  for (const L of boards.values())
    if (is(L.g)) {
      L.pic = null;
      L.photo.classList.remove('on');
      fill(L, now);
      size(L);
    }
  history.replaceState({ play: now.id }, '', E.link(now));
  name();
  return cover(now);
}
function reframe() {
  const L = boards.get(target);
  if (inside && L) L.el.style.transform = over(L, play.glassRect());
}
async function leave(fromHistory?: boolean) {
  if (!play.open() || leaving) return;
  leaving = true;
  try {
    // whatever goes wrong on the way, the next press has to be heard
    await play.upright();
    const g = play.game();
    if (!g) return;
    const to = play.glassRect();
    const was = current();
    const shot = await play.close().catch((e: unknown) => {
      console.warn(e);
      return null;
    }); // whatever went wrong, the way out stays open
    // A game opened by its address has no library behind it in the history: this becomes one.
    if (!fromHistory) {
      if (pushed) history.back();
      else history.replaceState(null, '', E.PLAY);
    }
    pushed = false;
    recents = await E.recent();
    if (recents.length) writeItem(localStore, 'jasm.back', 1);
    inside = false;
    shelf(filter, { ...was, id: g.id, nth: g.position });
    clearTimeout(resting);
    shine(false);
    const L = boards.get(target);
    if (!L) return;
    leftAt = g.id;
    if (shot && !g.adult) await show(L, shot, true, true);
    const home = L.el.style.transform;
    for (const el of [$('.top'), $('.now'), ...[...boards.values()].filter((M) => M !== L).map((M) => M.el)])
      el.style.visibility = 'hidden';
    L.el.classList.add('chosen');
    L.el.style.transform = over(L, to);
    main.inert = false;
    main.classList.remove('inside');
    const fade = play.hide();
    rest(true, L);
    await fly(L, home);
    L.el.classList.remove('chosen');
    await fade;
    $('#go').focus({ preventScroll: true });
  } finally {
    leaving = false;
  }
  settle();
}
addEventListener('popstate', () => void back());
async function back() {
  if (play.open()) return leave(true);
  const kept: unknown = history.state;
  const id = isRecord(kept) ? kept.play : undefined;
  if (!isString(id)) return;
  const i = indexOf(id);
  const asks = E.asked();
  const g = i < 0 && asks ? await E.named(asks, own).catch(() => null) : null;
  if (i >= 0) jump(i);
  else if (g) shelf(null, { id: g.id, nth: g.position });
  else return;
  void enter(true);
}

// ---------------------------------------------------------------- the bar, search and drawers
const map = trail($('.top'), { jump, home: () => void all() });
const {
  find,
  drawer,
  dlg,
  open: openFiles,
} = panels({
  library: {
    all,
    made,
    toGame,
    shelf,
    gather,
    current,
    prefs,
    keepPrefs,
    get own() {
      return own;
    },
    get placed() {
      return placed;
    },
  },
  said,
  enter: () => void enter(),
  playing: () => play.open(),
  rest: play.rest,
  leave,
});

/** Files from outside the page: the preview waits until they are in, or turned away. */
async function open(files: File[] | Promise<File[]>) {
  opening = true;
  try {
    await openFiles(files);
  } finally {
    opening = false;
  }
}

// ---------------------------------------------------------------- keys, pointer, wheel and controller
addEventListener('keydown', (e) => {
  if (play.open()) {
    if (!play.key(e) && e.key === 'Escape') {
      e.preventDefault();
      void leave();
    }
    return;
  }
  if (dlg.open || find.el.open || targetOf(e)?.closest('input, textarea, select') || e.metaKey || e.ctrlKey || e.altKey)
    return;
  const k = e.key;
  if (k === 'ArrowLeft' || k === 'ArrowRight') {
    e.preventDefault();
    go(target + (k === 'ArrowLeft' ? -1 : 1));
  } else if (k === 'PageUp' || k === 'PageDown') {
    e.preventDefault();
    letter(k === 'PageUp' ? -1 : 1);
  } else if (k === 'Home') {
    e.preventDefault();
    jump(sectionOf()?.from ?? 0);
  } else if (k === 'Escape' && filter) {
    e.preventDefault();
    void all();
  } else if (k === 'Enter' && (e.target === document.body || e.target === main)) {
    e.preventDefault();
    void enter();
  } else if (k === '/') {
    e.preventDefault();
    find.open('');
  } else if (/^[\p{L}\p{N}]$/u.test(k)) {
    e.preventDefault();
    find.open(k);
  }
});
addEventListener('keyup', (e) => {
  if (play.open()) play.keyup(e);
});
addEventListener('blur', () => play.blur());
prev.onclick = () => go(target - 1);
next.onclick = () => go(target + 1);
$('#go').onclick = () => enter();
$('.search').onclick = () => find.open('');
$('.menu').onclick = () => drawer('menu');
$('.add').onclick = () => drawer('add');
main.addEventListener('pointerdown', (e) => {
  dragged = false;
  if (e.button || inside || targetOf(e)?.closest('button, a, .way')) return;
  drag = { x: e.clientX, cam, t: performance.now(), v: 0, lx: e.clientX, on: false };
});
addEventListener('pointermove', (e) => {
  if (!drag) return;
  if (!drag.on && Math.abs(e.clientX - drag.x) < 7) return;
  if (!drag.on) {
    drag.on = dragged = true;
    unsettle();
  }
  const now = performance.now();
  drag.v = (e.clientX - drag.lx) / Math.max(1, now - drag.t);
  drag.lx = e.clientX;
  drag.t = now;
  let c = drag.cam - (e.clientX - drag.x) / view.step;
  if (n() <= 6) c = Math.max(-0.3, Math.min(n() - 0.7, c));
  cam = c;
  const t = Math.round(c);
  if (t !== target && (n() > 6 || (at(t) && t >= 0 && t < n()))) {
    target = t;
    name();
    need();
  }
  place();
});
const drop = () => {
  if (!drag) return;
  const d = drag;
  drag = null;
  if (!d.on) return;
  const to = Math.round(cam - Math.max(-3, Math.min(3, (d.v * 150) / view.step)));
  if (to === target) {
    if (!timer) timer = setTimeout(tick, 0);
  } else go(to);
  setTimeout(() => {
    dragged = false;
  });
};
addEventListener('pointerup', drop);
addEventListener('pointercancel', drop);
let rolled = 0;
let rolledAt = 0;
main.addEventListener(
  'wheel',
  (e) => {
    if (inside) return;
    const v = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    const now = performance.now();
    if (now - rolledAt > 250) rolled = 0;
    rolled += e.deltaMode ? v * 30 : v;
    rolledAt = now;
    if (Math.abs(rolled) >= 60) {
      go(target + Math.sign(rolled));
      rolled = Math.sign(rolled) * Math.min(59, Math.abs(rolled) - 60) * 0.5;
    }
  },
  { passive: true },
);
// Controllers: the stick or pad moves along the shelf, A plays, B goes back, Y searches, shoulders jump a
// letter. Up from the shelf are the maker and then the bar at the top; down leads back.
const under = $('#sub');
const above = $('.top', main);
const pads = new E.Pads(
  (input, down, pad, again) => {
    if (down) steering();
    if (answer(input, down, again)) return;
    if (play.open()) {
      if (play.pad(input, down, pad, pads.heldSince, again) === 'leave') void leave();
      return;
    }
    if (!down) return;
    const dir = way(input);
    const at_ = document.activeElement;
    const up = above.contains(at_);
    const maker = under.contains(at_);
    if (find.el.open) return find.pad(input, dir, again);
    if (dlg.open) {
      if (dir) steer(dlg, dir);
      else if (again) return;
      else if (input === 'b1') dlg.close();
      else if (input === 'b0') push(dlg);
      return;
    }
    if (dir === 'up') {
      if (!up)
        focus(
          (!maker && findElement('button', under)) || findElement('nav [aria-current]', above) || $('.search', above),
        );
      return;
    }
    if (dir === 'down') {
      focus((up && findElement('button', under)) || $('#go'));
      return;
    }
    if (dir && up) {
      steer(above, dir);
      return;
    }
    if (dir) {
      if (maker) focus($('#go'));
      go(target + (dir === 'left' ? -1 : 1));
    }
    if (again) return;
    if (input === 'b0') {
      if (!up && !maker) void enter();
      else if (at_ instanceof HTMLElement) at_.click();
    }
    if (input === 'b1') {
      if (up || maker) focus($('#go'));
      else if (filter) void all();
    }
    if (input === 'b3') find.open('', true);
    if (input === 'b4' || input === 'b5') letter(input === 'b4' ? -1 : 1);
    if (input === 'b2') drawer('menu');
  },
  (pad) => {
    if (setController(pad)) {
      play.padChanged();
      dispatchEvent(new Event('resize'));
    }
  },
);
addEventListener('resize', () => {
  if (!count) return;
  measure();
  for (const L of boards.values()) size(L);
  if (inside) reframe();
  else {
    place();
    name();
    light_();
  }
  play.layout();
});

// ---------------------------------------------------------------- start
await Promise.all([E.conf.start(), document.fonts.load('800 44px "Bricolage Grotesque"').catch(() => {})]);
const brought = await take(); // from the landing page
await gather(false);
[popular, recents] = await Promise.all([
  Promise.race([E.showcase(), sleep(6000).then(() => [])]),
  params.has('fresh') ? [] : E.recent(),
]); // the shelf does not wait long for its popular games
if (!navigator.onLine) here = E.sort([...(await E.downloaded()), ...own]);
measure();
await play.setup({
  rumble: (ms) => pads.rumble(ms),
  leave: () => void leave(),
  turned,
  moved: () => reframe(),
  pads: () => {
    pads.deadZone = E.conf.cfg.dead;
    const { cfg } = E.conf;
    const eight = (s: 'l' | 'r') => cfg.diagonals !== 'off' || /^\d$/.test(cfg.pad[s + '-up'] ?? '');
    pads.hasDiagonals = { l: eight('l'), r: eight('r') };
  },
});
/** Where the shelf was left, as far as it makes sense. */
const isAt = recordOf<At>(
  {},
  {
    id: isString,
    nth: (v): v is number => isNumber(v) && Number.isInteger(v) && v >= 0,
    title: isString,
    section: isString,
  },
);
// A link can name a game that is here or on the list and nothing else.
const address = E.asked();
const last = readItem(sessionStore, 'jasm.at', isAt);
let linked: Held | undefined;
let lost: unknown;
if (address)
  try {
    linked =
      [...popular, ...recents, ...here].find((g) => g.source.kind === 'catalog' && g.slug === address.slug) ??
      (await E.named(address, own));
  } catch (e) {
    lost = e;
  }
// Back in the middle of the list, its page comes first, so that nothing changes once it is seen.
if (!linked && last?.section === 'All games' && last.nth !== undefined && last.nth < E.list.length)
  await Promise.race([E.list.load(last.nth).catch(() => {}), sleep(6000)]);
shelf(null, linked ? { id: linked.id, nth: linked.position } : (!params.has('fresh') && last) || {});
// The warning comes over the library, before anything of the game is fetched or shown; who turns back is there.
if (linked?.adult && !warned.has(called(linked))) {
  history.replaceState(null, '', E.PLAY);
  document.title = play.TITLE;
  void enter();
} else if (linked) {
  // A game opened by its address: the library waits behind it.
  const L = boards.get(target);
  const to = play.prepare(linked, cover(linked));
  inside = true;
  if (L) {
    L.el.classList.add('chosen');
    L.el.style.transform = over(L, to);
  }
  main.classList.add('inside');
  main.inert = true;
  history.replaceState({ play: linked.id }, '', E.link(linked));
  void play.start(linked, forced);
  play.reveal();
} else if (address) {
  history.replaceState(null, '', E.PLAY);
  if (lost) missing(lost);
}
document.documentElement.classList.add('ready'); // first.js waits for it
E.ready().catch(() => {});
if (brought.length) void open(brought);
// Sources the visitor added may take a while: the shelf stands without them, then takes them in.
void gather(true).then(async () => {
  if (own.some((g) => !g.source.fixed) && !play.open() && !filter) shelf(null, current());
});
// The copy for days without a connection can wait until the first game has come.
setTimeout(keep, 6000);
// Installed, the app opens JAR files from the desktop.
window.launchQueue?.setConsumer(({ files }) => {
  if (files.length) void open(Promise.all(files.map((f) => f.getFile())));
});
