import type { Bytes } from '../shared/bytes.ts';
import type { Snapshot } from './machine/snapshot.ts';
import type { TypingHabits } from './player/letter-writer.ts';
import type { CoreSource } from './machine/machine.ts';
import type { PhoneScreenAction, PhoneScreen, ImagePixels } from './player/phone-screen-state.ts';
import type { UpscalerId } from './picture/upscaler-options.ts';
import type { Opening } from './discovery/game-opening.ts';
import type { ErrorKind } from '../shared/errors.ts';
import type { Pair, Turn } from './player/rotation.ts';

export type Message<Map, K extends keyof Map = keyof Map> = { [P in K]: { type: P } & Map[P] }[K];

export interface Moment extends Snapshot {
  clock: number;
}

export interface Screenshot {
  pixels: Bytes;
  width: number;
  height: number;
}

export interface HostRequest {
  id: number;
  what: number;
  a: number;
  b: number;
  name: string;
  data: Bytes | null;
}

export type HostReply = [status: number, data?: Bytes];

export interface PictureOptions {
  upscaler?: UpscalerId;
  originalShare?: number;
}

export interface RunOptions {
  frameMs?: number;
  speed?: number;
  mayUseFullCpu?: boolean;
  runsInBackground?: boolean;
}

export interface OpenOptions {
  jar: ArrayBuffer;
  save?: Bytes;
  attrs: string;
  width: number;
  height: number;
  maker?: number;
  frameMs?: number;
  mayUseFullCpu?: boolean;
  notifiesWhenHidden?: boolean;
  moment?: Moment;
  opening?: Opening;
  timeZoneOffset: number;
  abilities: number;
  turn: Turn;
  filesFolder?: string;
  runsInBackground?: boolean;
}

export const CHARACTER_TYPED = 2;

export interface WorkerMessages {
  init: { canvas: OffscreenCanvas | null; core: CoreSource | string; upscaler?: UpscalerId };
  open: OpenOptions;
  configure: RunOptions;
  setPicture: PictureOptions;
  setTurn: { turn: Turn };
  pictureShown: object;
  resize: { width: number; height: number };
  setSpeaker: { port?: MessagePort; isHeard?: boolean; isIdle?: boolean };
  key: { code: number; down: boolean | typeof CHARACTER_TYPED };
  typeLetter: { character: string };
  pointer: { x: number; y: number; what: number };
  phoneScreenAction: PhoneScreenAction;
  pause: { on: boolean };
  setHidden: { isHidden: boolean };
  hostReply: { id: number; status: number; data?: Bytes };
  decodedSound: { track: number; samples: Int16Array<ArrayBuffer>; channels: number; rate: number };
  snapshot: { id: number };
  screenshot: { id: number };
  ping: { id: number };
  log: { id: number };
  close: { id: number };
}

export interface WorkerAnswers {
  snapshot: Moment;
  screenshot: Screenshot;
  ping: true;
  log: string;
  close: true;
}

export type WorkerAnswer<K extends keyof WorkerAnswers = keyof WorkerAnswers> = {
  [P in K]: { type: 'answer'; to: P; id: number; value?: WorkerAnswers[P] };
}[K];

export interface GameState {
  fault?: string;
  errorKind?: ErrorKind;
  hasEnded?: boolean;
  leftSoftKey?: string;
  rightSoftKey?: string;
  isTyping?: boolean;
}

export interface GameStats {
  fps: number;
  load: number;
  wakesPerSecond: number;
  worstSliceMs: number;
  workload: number;
  clock: number;
  upscaler: UpscalerId | null;
  upscalerMs: number;
}

export type FallbackReason = '' | 'slow' | 'cannot';

export interface GameEvents {
  ready: object;
  opening: { progress: number };
  opened: { width: number; height: number };
  firstPicture: object;
  detailedPicture: object;
  takenOver: object;
  state: GameState;
  stats: GameStats;
  upscaler: { upscaler: UpscalerId; fallbackReason: FallbackReason };
  letterTyping: { isAvailable: boolean; isActive: boolean };
  phoneScreen: { screen: PhoneScreen | null; images: [number, ImagePixels][]; textRevision: number };
  save: { data: Bytes };
  vibrate: { ms: number };
  openUrl: { url: string };
}

export interface PageMessages extends GameEvents {
  showPicture: { picture: ImageBitmap };
  soundNeeded: object;
  hostRequest: { request: HostRequest };
  decodeSound: { track: number; data: Bytes };
}

export interface SnapshotJob {
  core: CoreSource | undefined;
  game: MachineOptions;
}

export type SnapshotResult = { machine: Snapshot; error?: undefined } | { machine?: undefined; error: string };

export type LetterJob =
  | { type: 'start'; core: CoreSource | undefined }
  | { type: 'look'; snapshot: Snapshot; clock: number }
  | { type: 'stop' };

export type LetterAnswer =
  | { type: 'learning' }
  | { type: 'looked'; takesLetters: boolean | null; habits: TypingHabits }
  | { type: 'failed' };

export interface MachineOptions {
  jar: ArrayBuffer;
  width: number;
  height: number;
  now: number;
  zone?: number;
  save?: Bytes;
  attrs?: string;
}

export interface ScreenSizes {
  certainty: 'own' | 'any' | 'unsure';
  sizes: Pair[];
}

export interface SizePreview {
  size: Pair;
  at?: number;
  pixels: Bytes | null;
}

export type ScreenSizeJob =
  | { id: number; what: 'game'; core: CoreSource | undefined; jar: ArrayBuffer; attrs: string; had?: ScreenSizes }
  | { id: number; what: 'shots'; sizes: Pair[]; at?: number };

export type ScreenSizeResult =
  | { id: number; what: 'game'; ok?: ScreenSizes; error?: string }
  | { id: number; what: 'shots'; ok?: SizePreview[]; error?: string };

export interface PreviewJob {
  core: CoreSource | undefined;
  jar: ArrayBuffer;
  attrs: string;
  width: number;
  height: number;
  knownMoment?: string;
  turn?: Turn;
}

export interface PreviewMoment {
  kind: 'play' | 'moving' | 'still' | 'title';
  until: number;
  keys: string;
  rate: number;
}

export interface PreviewResult {
  moment?: PreviewMoment | null;
  picture?: Blob | null;
  log?: (string | number | boolean)[][];
  searchMs?: number;
  openMs?: number;
  gameMs?: number;
  fault?: string;
  error?: string;
}
