export const STATE_FRAME = 0;
export const STATE_ENDED = 1;
export const STATE_VIBRATION = 2;
export const STATE_TYPING = 3;
export const STATE_UNSAVED = 4;
export const STATE_HEAP_KB = 5;
export const STATE_FOREIGN_TRACK = 7;
export const STATE_SOUNDING = 8;
export const STATE_REQUESTS = 9;
export const STATE_SCREEN_VERSION = 11;
export const STATE_SIZES_SEEN = 12;
export const STATE_FIRST_SIZE_SEEN = 1000;

export const SET_FRAME_MS = 0;
export const SET_KEY_MAKER = 1;
export const SET_ASIDE = 2;
export const SET_HOST_FEATURES = 3;
export const SET_TRANSLATION = 4;
export const SET_BUDGET = 5;
export const SET_WATCH_SIZES = 6;

export const TEXT_FAULT = 0;
export const TEXT_LOG = 1;
export const TEXT_URL = 2;
export const TEXT_LEFT_KEY = 3;
export const TEXT_RIGHT_KEY = 4;

export const PROBE_MANIFEST = 0;
export const PROBE_ICON = 1;
export const PROBE_SCREEN = 2;

export const ABOUT_INTERFACE_SHAPE = 0;
export const ABOUT_METHOD_AT = 1;
export const ABOUT_IS_INSTANCE = 2;
export const ABOUT_BUILT_IN = 3;

export interface Abi {
  readonly memory: WebAssembly.Memory;
  __wasm_call_ctors(): void;
  blood_alloc(size: number, align: number): number;
  blood_free(at: number, size: number): void;
  jm_open(
    jar: number,
    jarSize: number,
    width: number,
    height: number,
    now: number,
    zone: number,
    save: number,
    saveSize: number,
    attrs: number,
    attrsSize: number,
  ): bigint;
  jm_close(h: bigint): void;
  jm_advance(h: bigint, now: number, budget: number): number;
  jm_go(h: bigint): number;
  jm_hook(h: bigint, at: number, mp: number): void;
  jm_native(h: bigint, id: number): number;
  jm_about(h: bigint, what: number, x: number, y: number): number;
  jm_rem(x: number, y: number): number;
  jm_frame(h: bigint, out: number, room: number): number;
  jm_pixels(h: bigint, out: number, room: number): number;
  jm_key(h: bigint, code: number, down: number): void;
  jm_pointer(h: bigint, x: number, y: number, what: number): void;
  jm_audio(h: bigint, out: number, room: number): number;
  jm_state(h: bigint, what: number): number;
  jm_set(h: bigint, what: number, value: number): void;
  jm_text(h: bigint, what: number, out: number, room: number): number;
  jm_ask(h: bigint, out: number, room: number): number;
  jm_answer(h: bigint, id: number, status: number, data: number, size: number): void;
  jm_screen(h: bigint, out: number, room: number): number;
  jm_image(h: bigint, i: number, out: number, room: number): number;
  jm_act(h: bigint, id: number, what: number, item: number, value: number, data: number, size: number): void;
  jm_save(h: bigint, out: number, room: number): number;
  jm_track(h: bigint, track: number, out: number, room: number): number;
  jm_track_fill(h: bigint, track: number, samples: number, size: number, channels: number, rate: number): void;
  jm_probe(jar: number, size: number, what: number, out: number, room: number): number;
}

export const isAbi = (x: WebAssembly.Exports): x is WebAssembly.Exports & Abi =>
  x.memory instanceof WebAssembly.Memory && typeof x.jm_open === 'function';
