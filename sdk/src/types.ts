export type PhoneKey =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'fire'
  | 'softl'
  | 'softr'
  | '0'
  | '1'
  | '2'
  | '3'
  | '4'
  | '5'
  | '6'
  | '7'
  | '8'
  | '9'
  | 'star'
  | 'hash';

export type ControllerAction = PhoneKey | 'pause' | 'keep';

export type Upscaler = 'scalefx' | 'xbr' | 'artcnn' | 'superxbr' | 'omniscale' | 'crisp' | 'lcd' | 'pixels';

export type JarFile = Blob | ArrayBuffer | Uint8Array;
export interface JarDownload {
  signal?: AbortSignal;
  onProgress?: (share: number) => void;
}
export type JarSource = string | URL | JarFile | ((download: JarDownload) => Promise<JarFile>);

export type ScreenSize = `${number}x${number}`;

export type PlayerState = 'empty' | 'ready' | 'loading' | 'running' | 'paused' | 'ended' | 'failed' | 'closed';

export type JasmErrorCode =
  | 'jar-missing'
  | 'jar-blocked'
  | 'jar-damaged'
  | 'offline'
  | 'files-missing'
  | 'browser-too-old'
  | 'game-error'
  | 'emulator-crash'
  | 'not-responding'
  | 'storage-failed'
  | 'moment-outdated'
  | 'not-running'
  | 'wrong-use';

export interface JasmStorage {
  load(key: string): Promise<Uint8Array | null | undefined>;
  save(key: string, value: Uint8Array): Promise<unknown>;
  remove(key: string): Promise<unknown>;
  list(prefix: string): Promise<string[]>;
}

export interface PlayerSettings {
  upscaler: Upscaler;
  size: 'fill' | 'whole' | 'small';
  turn: 'none' | 'left' | 'right';
  volume: number;
  muted: boolean;
  keypad: 'auto' | 'on' | 'off';
  diagonals: 'arrows' | 'numbers' | 'off';
  keyVibration: number;
  gameVibration: boolean;
  stickDeadZone: number;
  keyboard: Record<string, PhoneKey>;
  controller: Record<string, ControllerAction>;
  screen: 'auto' | ScreenSize;
  phone: 'auto' | 'nokia' | 'siemens' | 'motorola' | 'old-motorola';
  speed: number;
  frameRate: number;
  program: number;
  fullProcessor: boolean;
  runHidden: boolean;
}

export interface PlayerOptions {
  jar?: JarSource;
  title?: string;
  gameId?: string;
  descriptor?: string;
  poster?: string;
  autoplay?: boolean;
  controls?: boolean;
  layout?: 'flow' | 'fill';
  drop?: boolean;
  storage?: JasmStorage;
  settings?: Partial<PlayerSettings>;
  allow?: readonly ('files' | 'camera')[];
  language?: string;
  styles?: boolean;
}

export interface SavedMoment {
  id: string;
  when: Date;
  picture: Blob | null;
  isOutdated: boolean;
}

export interface PlayerEvents {
  state: PlayerState;
  error: Error & { code: JasmErrorCode };
  settings: Readonly<PlayerSettings>;
  moment: SavedMoment;
  save: undefined;
  link: string;
  fps: number;
}

export interface JasmPlayer {
  readonly element: HTMLElement;
  readonly state: PlayerState;
  readonly title: string;
  readonly gameId: string;
  readonly screen: { readonly width: number; readonly height: number } | null;
  readonly settings: Readonly<PlayerSettings>;
  open(jar: JarSource, options?: Pick<PlayerOptions, 'title' | 'gameId' | 'descriptor' | 'poster'>): Promise<void>;
  play(): Promise<void>;
  pause(): void;
  restart(): Promise<void>;
  update(options: PlayerOptions): void;
  changeSettings(settings: Partial<PlayerSettings>): void;
  hold(key: PhoneKey): void;
  release(key: PhoneKey): void;
  press(key: PhoneKey, ms?: number): Promise<void>;
  screenshot(): Promise<Blob>;
  saveMoment(): Promise<SavedMoment>;
  moments(): Promise<SavedMoment[]>;
  openMoment(id: string): Promise<void>;
  removeMoment(id: string): Promise<void>;
  enterFullScreen(): Promise<void>;
  leaveFullScreen(): Promise<void>;
  on<Name extends keyof PlayerEvents>(name: Name, listener: (event: PlayerEvents[Name]) => void): () => void;
  close(): Promise<void>;
}
export interface JasmPlayerElement extends HTMLElement {
  storage: JasmStorage | null;
  open(jar: JarFile | string, options?: { title?: string }): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  restart(): Promise<void>;
  changeSettings(settings: Partial<PlayerSettings>): Promise<void>;
  press(key: PhoneKey, ms?: number): Promise<void>;
  hold(key: PhoneKey): Promise<void>;
  release(key: PhoneKey): Promise<void>;
  screenshot(): Promise<Blob>;
}
