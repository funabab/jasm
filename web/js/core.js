// The emulator core: a thin wrapper over the WebAssembly exports of `wasm/abi.blood`.
// Works in a page, a worker and Node alike.

let module; // compiled once; every game gets an instance and memory of its own

/** Compiles the module. `source` is a Response, a promise of one, or bytes. */
export async function load(source) {
  if (module) return;
  source = await source;
  module = source instanceof ArrayBuffer || ArrayBuffer.isView(source)
    ? await WebAssembly.compile(source)
    : await WebAssembly.compileStreaming(source);
}

class Memory {
  constructor() {
    this.x = new WebAssembly.Instance(module, {}).exports;
    this.x.__wasm_call_ctors?.();
  }
  bytes(at, n) { return new Uint8Array(this.x.memory.buffer, at, n); }
  /** Runs `f(ptr, len)` with `data` copied into the module. */
  lend(data, f) {
    const n = data?.byteLength ?? 0;
    if (!n) return f(8, 0);
    const at = this.x.blood_alloc(n, 16);
    this.bytes(at, n).set(ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, n) : new Uint8Array(data));
    try { return f(at, n); } finally { this.x.blood_free(at, n); }
  }
  /** Collects what `f(ptr, len)` writes, asking again when it needs more room. */
  collect(f, room = 256) {
    for (;;) {
      const at = this.x.blood_alloc(room, 16);
      const n = f(at, room) >>> 0;
      const out = n <= room ? this.bytes(at, n).slice() : null;
      this.x.blood_free(at, room);
      if (out) return out;
      room = n;
    }
  }
}
const text = (b) => new TextDecoder().decode(b);

/** Manifest text, icon file and likely screen (`240x320` or nothing) of a JAR, without running it. */
export function probe(jar) {
  const m = new Memory();
  return m.lend(jar, (p, n) => ({
    manifest: text(m.collect((q, k) => m.x.jm_probe(p, n, 0, q, k), 2048)),
    icon: m.collect((q, k) => m.x.jm_probe(p, n, 1, q, k), 8192),
    screen: text(m.collect((q, k) => m.x.jm_probe(p, n, 2, q, k), 16)),
  }));
}

export class Machine {
  /** @param {{jar: ArrayBuffer, width: number, height: number, now: number, zone?: number, save?: Uint8Array, attrs?: string}} o */
  constructor(o) {
    const m = this.m = new Memory();
    const wasm = this.x = m.x;
    const attrs = new TextEncoder().encode(o.attrs ?? '');
    this.width = o.width;
    this.height = o.height;
    this.h = this.m.lend(o.jar, (jp, jn) => this.m.lend(o.save, (sp, sn) => this.m.lend(attrs, (ap, an) =>
      wasm.jm_open(jp, jn, o.width, o.height, o.now, o.zone ?? 0, sp, sn, ap, an))));
    this.size = o.width * o.height * 4;
    this.px = wasm.blood_alloc(this.size, 16);
    this.soundRoom = 44100;
    this.sound = wasm.blood_alloc(this.soundRoom * 8, 16);
  }
  /** The whole machine as it stands. Only the build that made a snapshot can bring it back. */
  snapshot() {
    const { width, height, h, px, sound } = this;
    return { width, height, h, px, sound, memory: new Uint8Array(this.x.memory.buffer).slice() };
  }
  static restore(s) {
    const m = new Memory(), it = Object.create(Machine.prototype);
    const lack = s.memory.length - m.x.memory.buffer.byteLength;
    if (lack > 0) m.x.memory.grow(lack / 65536);
    new Uint8Array(m.x.memory.buffer).set(s.memory);
    return Object.assign(it, { m, x: m.x, width: s.width, height: s.height, h: s.h, px: s.px, sound: s.sound, size: s.width * s.height * 4, soundRoom: 44100 });
  }
  /** Lets go of the instance; the browser frees its memory. */
  close() { this.m = this.x = null; }
  /** Runs up to `now`; answers how many milliseconds the game can wait. */
  advance(now, budget) { return this.x.jm_advance(this.h, now, budget); }
  /** The screen as BGRA bytes, copied into `out` or into a new array. */
  pixels(out = new Uint8Array(this.size)) {
    this.x.jm_pixels(this.h, this.px, this.size);
    out.set(this.m.bytes(this.px, this.size));
    return out;
  }
  key(code, down) { this.x.jm_key(this.h, code, down ? 1 : 0); }
  pointer(x, y, what) { this.x.jm_pointer(this.h, x | 0, y | 0, what); }
  /** Interleaved stereo floats at 44100 Hz made since the last call. */
  audio() {
    const n = this.x.jm_audio(this.h, this.sound, this.soundRoom * 8);
    return new Float32Array(this.x.memory.buffer, this.sound, n >> 2).slice();
  }
  get frame() { return this.x.jm_state(this.h, 0); }
  get ended() { return this.x.jm_state(this.h, 1) !== 0; }
  get vibrate() { return this.x.jm_state(this.h, 2); }
  get typing() { return this.x.jm_state(this.h, 3) !== 0; }
  get unsaved() { return this.x.jm_state(this.h, 4) !== 0; }
  get heapKB() { return this.x.jm_state(this.h, 5); }
  /** Next track to decode outside, 0 for none. */
  get foreign() { return this.x.jm_state(this.h, 7); }
  track(t) { return this.m.collect((p, n) => this.x.jm_track(this.h, t, p, n), 65536); }
  fill(t, samples, channels, rate) { this.m.lend(samples, (p, n) => this.x.jm_track_fill(this.h, t, p, n, channels, rate)); }
  /** Whose key codes the game expects: 0 Nokia, 1 Siemens, 2 Motorola. */
  set maker(n) { this.x.jm_set(this.h, 1, n); }
  set frameMs(ms) { this.x.jm_set(this.h, 0, ms); }
  say(what) { return text(this.m.collect((p, n) => this.x.jm_text(this.h, what, p, n))); }
  get fault() { return this.say(0); }
  get log() { return this.say(1); }
  get url() { return this.say(2); }
  get softKeys() { return [this.say(3), this.say(4)]; }
  save() { return this.m.collect((p, n) => this.x.jm_save(this.h, p, n), 65536); }
}
