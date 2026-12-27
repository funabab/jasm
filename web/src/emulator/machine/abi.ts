// The functions of the emulator's module that this host calls, as wasm/abi.blood exports them.
// tests/unit/emulator-constants.test.ts compares the two, and a site is only built with the emulator that was made from
// that file. `h` is the game; a pointer and a length stand for bytes in the module's memory.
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
/** Whether a module is the emulator. That it has all of the above is known before it gets here. */
export const isAbi = (x: WebAssembly.Exports): x is WebAssembly.Exports & Abi =>
  x.memory instanceof WebAssembly.Memory && typeof x.jm_open === 'function';
