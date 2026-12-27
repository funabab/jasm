// What the page and its workers say to each other. A message is one of these records with its name in `t`.
import type { Bytes, Core, Snapshot } from './machine/machine.ts';
import type { Deed, Face, Pixels } from './player/phone-screen-state.ts';
import type { Look } from './picture/upscaler-options.ts';
import type { Opening } from './discovery/game-opening.ts';
import type { Kind } from '../shared/errors.ts';
import type { Pair, Turn } from './player/rotation.ts';

/** A message of `Map`: `{ t: 'size', w, h }`. With a name, that one; without, any of them. */
export type Message<Map, K extends keyof Map = keyof Map> = { [P in K]: { t: P } & Map[P] }[K];

/** A machine at rest and the clock it had, which is all of a game at one moment. */
export interface Moment extends Snapshot {
  clock: number;
}
/** What the phone shows: BGRA bytes, as it is turned for the visitor. */
export interface Shot {
  px: Bytes;
  w: number;
  h: number;
}
/** Something a game asks of its host (docs/ports.md, "An ask"). */
export interface Ask {
  id: number;
  what: number;
  a: number;
  b: number;
  name: string;
  data: Bytes | null;
}
/** The answer to it: 0 or more when it went well. */
export type Reply = [status: number, data?: Bytes];

/** How the game is drawn large: `split` is how much of it, from the left, is left as it is. */
export interface Drawing {
  look?: Look;
  split?: number;
}
/** What of a game can be changed while it runs. */
export interface Tuning {
  frameMs?: number;
  speed?: number;
  swift?: boolean;
  background?: boolean;
}
/** A game to be opened; see `Player` for what the fields mean. */
export interface Opened {
  jar: ArrayBuffer;
  save?: Bytes;
  attrs: string;
  width: number;
  height: number;
  maker?: number;
  frameMs?: number;
  swift?: boolean;
  aside?: boolean;
  state?: Moment;
  opening?: Opening;
  zone: number;
  can: number;
  turn: Turn;
  files?: string;
  background?: boolean;
}

/** From the page to the worker of a game. */
export interface ToGame {
  init: { canvas: OffscreenCanvas | null; core: Core | string; look?: Look };
  open: Opened;
  tune: Tuning;
  look: { look: Drawing };
  bend: { turn: Turn };
  got: object;
  size: { w: number; h: number };
  sound: { port?: MessagePort; on?: boolean; idle?: boolean };
  /** `down` 2: a character from a real keyboard. */
  key: { code: number; down: boolean | 2 };
  letter: { ch: string };
  pointer: { x: number; y: number; what: number };
  act: Deed;
  pause: { on: boolean };
  hide: { on: boolean };
  told: { id: number; of: number; status: number; data?: Bytes };
  fill: { track: number; samples: Int16Array<ArrayBuffer>; channels: number; rate: number };
  snapshot: { id: number };
  shot: { id: number };
  ping: { id: number };
  log: { id: number };
  close: { id: number };
}
/** What the worker answers when it is asked for something. */
export interface Answers {
  snapshot: Moment;
  shot: Shot;
  ping: true;
  log: string;
  close: true;
}
export type Answer<K extends keyof Answers = keyof Answers> = {
  [P in K]: { t: 'answer'; to: P; id: number; value?: Answers[P] };
}[K];

/** How a game is: `fault` why it stopped, if it did, `left` and `right` what its soft keys do. */
export interface State {
  fault?: string;
  kind?: Kind;
  ended?: boolean;
  left?: string;
  right?: string;
  typing?: boolean;
}
export interface Stats {
  fps: number;
  load: number;
  wakes: number;
  worst: number;
  work: number;
  clock: number;
  using: Look | null;
  cost: number;
}
/** What happens to a game, for whoever hears of it from its Player. */
export interface GameNews {
  ready: object;
  opening: { part: number };
  opened: { width: number; height: number };
  /** The game has drawn something, and there is something to look at. */
  begun: object;
  lively: object;
  /** Somebody plays a game that showed itself off. */
  taken: object;
  state: State;
  stats: Stats;
  drawn: { using: Look; why: '' | 'slow' | 'cannot' };
  letters: { able: boolean; on: boolean };
  screen: { face: Face | null; images: [number, Pixels][]; n: number };
  save: { data: Bytes };
  buzz: { ms: number };
  url: { url: string };
}
/** From the worker to the page: news, and what only the page can do. */
export interface ToPage extends GameNews {
  put: { picture: ImageBitmap };
  loud: object;
  ask: { of: number; q: Ask };
  decode: { track: number; data: Bytes };
}

// ---------------------------------------------------------------- the workers that are asked one thing
/** To opener.ts, and what it answers. */
export interface OpenerJob {
  core: Core | undefined;
  game: Start;
}
export type OpenerResult = { machine: Snapshot; error?: undefined } | { machine?: undefined; error: string };

/** A game to be started, as `Machine` takes it. */
export interface Start {
  jar: ArrayBuffer;
  width: number;
  height: number;
  now: number;
  zone?: number;
  save?: Bytes;
  attrs?: string;
}

/** Sizes a game may be made for, the likeliest first; size.ts says what `how` means. */
export interface Sizes {
  how: 'own' | 'any' | 'unsure';
  sizes: Pair[];
}
/** One moment of a game at one size; `px` is null when it did not get there. */
export interface Still {
  size: Pair;
  at?: number;
  px: Bytes | null;
}
/** To size-worker.ts: a game first, then the sizes to show it at. */
export type SizeJob =
  | { id: number; what: 'game'; core: Core | undefined; jar: ArrayBuffer; attrs: string; had?: Sizes }
  | { id: number; what: 'shots'; sizes: Pair[]; at?: number };
export type SizeResult =
  | { id: number; what: 'game'; ok?: Sizes; error?: string }
  | { id: number; what: 'shots'; ok?: Still[]; error?: string };

/** To finder-worker.ts. */
export interface FinderJob {
  core: Core | undefined;
  jar: ArrayBuffer;
  attrs: string;
  width: number;
  height: number;
  still?: string;
  turn?: Turn;
  debug?: boolean;
}
/** A moment worth showing and the presses that lead there. */
export interface Best {
  kind: 'play' | 'moving' | 'still' | 'title';
  until: number;
  keys: string;
  rate: number;
}
export interface FinderResult {
  note?: Best | null;
  png?: Blob | null;
  /** What it did, for whoever wants to know why. */
  log?: (string | number | boolean)[][];
  ms?: number;
  open?: number;
  phone?: number;
  fault?: string;
  screens?: { t: number; kind: string; png: Blob }[];
  error?: string;
}
