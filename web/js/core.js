// The emulator core: a thin wrapper over the WebAssembly exports of `wasm/abi.blood`.
// Works in a page, a worker and Node alike.
import { Jit } from './jit.js';

let module; // compiled once; every game gets an instance and memory of its own
// Safari before 18 ends the page when two instances of one module have memories of different kinds
// (WebKit's jitCompileSIMDFunction), and it gives the faster kind to four at a time only. There
// every instance is made from a module of its own, compiled from `bytes`. `URL.parse` came with 18.
const ALONE = typeof URL.parse !== 'function' && /AppleWebKit\/6/.test(globalThis.navigator?.userAgent);
let bytes;

/** Compiles the module. `source` is a Response, a promise of one, bytes, or a module compiled elsewhere. */
export async function load(source) {
  if (module || bytes) return;
  source = await (typeof source === 'function' ? source() : source);
  if (ALONE && !(source instanceof WebAssembly.Module)) {
    source = source instanceof Response ? await source.arrayBuffer() : source;
    module = await WebAssembly.compile(source);
    bytes = source;
    return;
  }
  module =
    source instanceof WebAssembly.Module
      ? source
      : source instanceof ArrayBuffer || ArrayBuffer.isView(source)
        ? await WebAssembly.compile(source)
        : await WebAssembly.compileStreaming(source);
}
/** The module once it is loaded, or what to make it from, for handing it to a worker. */
export const loaded = () => bytes ?? module;
/** The module for one more instance. */
function another() {
  const m = module ?? new WebAssembly.Module(bytes);
  if (bytes) module = null;
  return m;
}

class Memory {
  constructor() {
    this.x = new WebAssembly.Instance(another(), {}).exports;
    this.x.__wasm_call_ctors?.();
  }
  bytes(at, n) {
    return new Uint8Array(this.x.memory.buffer, at, n);
  }
  /** Runs `f(ptr, len)` with `data` copied into the module. */
  lend(data, f) {
    const n = data?.byteLength ?? 0;
    if (!n) return f(8, 0);
    const at = this.x.blood_alloc(n, 16);
    this.bytes(at, n).set(
      ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, n) : new Uint8Array(data),
    );
    try {
      return f(at, n);
    } finally {
      this.x.blood_free(at, n);
    }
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

// A snapshot leaves out the pages that hold nothing, which is most of a machine: 'JSNP', the
// page count, then for every run of used pages its first page, its length and the bytes.
const PAGE = 4096;
const MAGIC = 0x504e534a;
const isPacked = (b) =>
  b.length >= 8 && b.byteOffset % 4 === 0 && new Uint32Array(b.buffer, b.byteOffset, 1)[0] === MAGIC;
function pack(all) {
  const words = new Uint32Array(all.buffer, all.byteOffset, all.length >> 2);
  const pages = all.length / PAGE;
  const per = PAGE / 4;
  const runs = [];
  let used = 0;
  for (let p = 0; p < pages; p++) {
    let i = p * per;
    const end = i + per;
    while (i < end && words[i] === 0) i++;
    if (i === end) continue;
    const last = runs[runs.length - 1];
    if (last && last[0] + last[1] === p) last[1]++;
    else runs.push([p, 1]);
    used++;
  }
  const out = new Uint8Array(8 + runs.length * 8 + used * PAGE);
  const head = new DataView(out.buffer);
  head.setUint32(0, MAGIC, true);
  head.setUint32(4, pages, true);
  let at = 8;
  for (const [p, n] of runs) {
    head.setUint32(at, p, true);
    head.setUint32(at + 4, n, true);
    out.set(all.subarray(p * PAGE, (p + n) * PAGE), at + 8);
    at += 8 + n * PAGE;
  }
  return out;
}
/** Lays a packed snapshot into `all`, whose bytes from `had` on are new and so hold nothing. */
function unpack(b, all, had) {
  const head = new DataView(b.buffer, b.byteOffset, b.length);
  all.fill(0, 0, had); // writing to the rest would only make the browser count it as used
  for (let at = 8; at < b.length;) {
    const p = head.getUint32(at, true);
    const n = head.getUint32(at + 4, true);
    all.set(b.subarray(at + 8, at + 8 + n * PAGE), p * PAGE);
    at += 8 + n * PAGE;
  }
}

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
    const m = (this.m = new Memory());
    const wasm = (this.x = m.x);
    const attrs = new TextEncoder().encode(o.attrs ?? '');
    this.width = o.width;
    this.height = o.height;
    this.h = this.m.lend(o.jar, (jp, jn) =>
      this.m.lend(o.save, (sp, sn) =>
        this.m.lend(attrs, (ap, an) => wasm.jm_open(jp, jn, o.width, o.height, o.now, o.zone ?? 0, sp, sn, ap, an)),
      ),
    );
    this.size = o.width * o.height * 4;
    this.px = wasm.blood_alloc(this.size, 16);
    this.soundRoom = 44100;
    this.sound = wasm.blood_alloc(this.soundRoom * 8, 16);
  }
  /**
   * Opens a game as `new Machine(o)` does, in a memory that holds only what the game uses.
   *
   * Opening fills the game's 64 MB of guest memory with zeros, and a browser counts a page as
   * used once it is written, whatever was written: about 100 MB for a game that touches 30. Pages
   * of a new memory that nobody wrote cost nothing. So the game is opened in a worker of its own,
   * comes back as a snapshot without its empty pages, and that worker is ended, which gives its
   * memory back at once. The machine is the same to the last byte. Where there are no workers
   * (Node), or one cannot be started, the game is opened here and moved, and the first memory
   * goes when the garbage collector gets to it.
   * @returns {Promise<Machine>}
   */
  static open(o) {
    const here = () => {
      const m = new Machine(o);
      m.move();
      return m;
    };
    if (typeof Worker === 'undefined') return Promise.resolve().then(here);
    return new Promise((ok, no) => {
      let w;
      let done = false;
      const end = (f) => {
        if (done) return;
        done = true;
        w?.terminate();
        try {
          ok(f());
        } catch (e) {
          no(e);
        }
      };
      try {
        w = new Worker(new URL('./opener.js', import.meta.url), { type: 'module' });
      } catch {
        end(here);
        return;
      }
      w.onmessage = ({ data }) =>
        end(data.machine ? () => Object.assign(Machine.restore(data.machine), { stale: false }) : here);
      w.onerror = (e) => {
        e.preventDefault?.();
        end(here);
      };
      w.postMessage({ core: loaded(), game: o });
    });
  }
  /** Moves the machine into a new instance, leaving its empty pages behind. */
  move() {
    Object.assign(this, Machine.restore(this.snapshot()), { stale: false });
  }
  /** The whole machine as it stands, without its empty pages. Only the build that made a snapshot can bring it back. */
  snapshot() {
    const { width, height, h, px, sound } = this;
    return { width, height, h, px, sound, memory: pack(new Uint8Array(this.x.memory.buffer)) };
  }
  static restore(s) {
    const m = new Memory();
    const it = Object.create(Machine.prototype);
    const had = m.x.memory.buffer.byteLength;
    const packed = isPacked(s.memory);
    const size = packed ? new Uint32Array(s.memory.buffer, s.memory.byteOffset, 2)[1] * PAGE : s.memory.length;
    const lack = size - m.x.memory.buffer.byteLength;
    if (lack > 0) m.x.memory.grow(Math.ceil(lack / 65536));
    const all = new Uint8Array(m.x.memory.buffer);
    if (packed) unpack(s.memory, all, had);
    else all.set(s.memory);
    return Object.assign(it, {
      m,
      x: m.x,
      width: s.width,
      height: s.height,
      h: s.h,
      px: s.px,
      sound: s.sound,
      size: s.width * s.height * 4,
      soundRoom: 44100,
      stale: true,
    });
  }
  /** Makes this machine what `s` says, in the memory it has; null when that is too small. For one that is thrown away again and again (letters.js). */
  refill(s) {
    if (!isPacked(s.memory)) return null;
    const pages = new Uint32Array(s.memory.buffer, s.memory.byteOffset, 2)[1];
    const all = new Uint8Array(this.x.memory.buffer);
    if (pages * PAGE > all.length) return null;
    // Only pages that hold something are cleared: writing to one makes the browser count it.
    const words = new Uint32Array(all.buffer);
    const per = PAGE / 4;
    for (let p = all.length / PAGE - 1; p >= 0; p--) {
      let i = p * per;
      const end = i + per;
      while (i < end && words[i] === 0) i++;
      if (i < end) words.fill(0, i, end);
    }
    unpack(s.memory, all, 0);
    return Object.assign(this, {
      width: s.width,
      height: s.height,
      h: s.h,
      px: s.px,
      sound: s.sound,
      size: s.width * s.height * 4,
      stale: true,
    });
  }
  /** Has the interpreter do everything, for a machine that runs only for a moment. */
  still() {
    this.jit = null;
    this.x.jm_set(this.h, 4, 0);
  }
  /** Lets go of the instance; the browser frees its memory. */
  close() {
    this.m = this.x = this.jit = null;
  }
  /** Runs up to `now`; answers how many milliseconds the game can wait. */
  advance(now, budget) {
    if (this.jit === undefined)
      this.jit = Machine.jit && this.x.jm_go ? new Jit(this.x, this.h, Machine.jit === 'all') : null;
    let wait = this.x.jm_advance(this.h, now, budget);
    while (wait === -1) wait = this.jit.go();
    return wait;
  }
  /** Whether to translate code that runs often to WebAssembly (jit.js) rather than interpret it. The game does the same either way. 'all' does not wait to see, which is for tests. */
  static jit = true;
  /** The screen as BGRA bytes, copied into `out` or into a new array. */
  pixels(out = new Uint8Array(this.size)) {
    this.x.jm_pixels(this.h, this.px, this.size);
    out.set(this.m.bytes(this.px, this.size));
    return out;
  }
  /**
   * The screen as BGRA bytes when it differs from what this call gave last, else null. The array
   * is the machine's own and is written over by the next call.
   */
  picture() {
    const x = this.x;
    if (!x.jm_frame) return this.pixels((this.shown ??= new Uint8Array(this.size))); // a module from before jm_frame
    if (this.stale) {
      this.m.bytes(this.px, 1)[0] ^= 255;
      this.stale = false;
    } // brought back from a snapshot: the host has shown nothing yet
    if (!x.jm_frame(this.h, this.px, this.size) && this.shown) return null;
    (this.shown ??= new Uint8Array(this.size)).set(this.m.bytes(this.px, this.size));
    return this.shown;
  }
  /** `down` 2 says that `code` is a character from a real keyboard, not a key of the phone. */
  key(code, down) {
    this.x.jm_key(this.h, code, +down);
  }
  pointer(x, y, what) {
    this.x.jm_pointer(this.h, x | 0, y | 0, what);
  }
  /** Interleaved stereo floats at 44100 Hz made since the last call; null while the game is silent. */
  audio() {
    const n = this.x.jm_audio(this.h, this.sound, this.soundRoom * 8);
    return n ? new Float32Array(this.x.memory.buffer, this.sound, n >> 2).slice() : null;
  }
  /** Whether the game is making sound, which has to be fetched steadily. */
  get sounding() {
    return this.x.jm_state(this.h, 8) !== 0;
  }
  get frame() {
    return this.x.jm_state(this.h, 0);
  }
  get ended() {
    return this.x.jm_state(this.h, 1) !== 0;
  }
  get vibrate() {
    return this.x.jm_state(this.h, 2);
  }
  get typing() {
    return this.x.jm_state(this.h, 3) !== 0;
  }
  get unsaved() {
    return this.x.jm_state(this.h, 4) !== 0;
  }
  get heapKB() {
    return this.x.jm_state(this.h, 5);
  }
  /** Gathers the sizes the game draws at, for size.js. */
  set watch(on) {
    this.x.jm_set(this.h, 6, on ? 1 : 0);
  }
  /** What was gathered, six numbers for each: see `note` in core/nat_lcdui.blood. */
  get seen() {
    return Int32Array.from({ length: this.x.jm_state(this.h, 12) }, (_, i) => this.x.jm_state(this.h, 1000 + i));
  }
  /** Next track to decode outside, 0 for none. */
  get foreign() {
    return this.x.jm_state(this.h, 7);
  }
  track(t) {
    return this.m.collect((p, n) => this.x.jm_track(this.h, t, p, n), 65536);
  }
  fill(t, samples, channels, rate) {
    this.m.lend(samples, (p, n) => this.x.jm_track_fill(this.h, t, p, n, channels, rate));
  }
  /** Whose key codes the game expects: 0 Nokia, 1 Siemens, 2 Motorola. */
  set maker(n) {
    this.x.jm_set(this.h, 1, n);
  }
  set frameMs(ms) {
    this.x.jm_set(this.h, 0, ms);
  }
  /** The player left the game (true) or came back: it is paused and resumed as by a phone call. */
  set aside(on) {
    this.x.jm_set(this.h, 2, on ? 1 : 0);
  }
  say(what) {
    return text(this.m.collect((p, n) => this.x.jm_text(this.h, what, p, n)));
  }
  get fault() {
    return this.say(0);
  }
  get log() {
    return this.say(1);
  }
  get url() {
    return this.say(2);
  }
  get softKeys() {
    return [this.say(3), this.say(4)];
  }
  /** Changes when the phone's own screen may have; 0 while the host has none to show. */
  get faced() {
    return this.x.jm_screen ? this.x.jm_state(this.h, 11) : 0;
  }
  /** What is on the phone's own screen, as JSON (docs/ports.md). */
  get face() {
    return text(this.m.collect((p, n) => this.x.jm_screen(this.h, p, n), 2048));
  }
  /** The pixels of an image the screen names, as BGRA bytes. */
  image(i, size) {
    return this.m.collect((p, n) => this.x.jm_image(this.h, i, p, n), Math.max(size, 16));
  }
  /** What the player did on it. */
  act({ id, what, item, value, text: t }) {
    this.m.lend(t === undefined ? null : new TextEncoder().encode(t), (p, n) =>
      this.x.jm_act(this.h, id, what, item, value, p, n),
    );
  }
  save() {
    return this.m.collect((p, n) => this.x.jm_save(this.h, p, n), 65536);
  }
  /** What this build can do with a host's help, as bits: 1 HTTP, 2 sockets, 4 files, 8 a camera, 16 Bluetooth, 32 the phone's own screens. */
  get built() {
    return this.x.jm_ask ? this.x.jm_state(this.h, 10) : 0;
  }
  /** What the host does for the game, as the same bits. Set once a machine is opened or brought back. */
  set can(bits) {
    if (this.x.jm_ask) this.x.jm_set(this.h, 3, bits);
  }
  /**
   * The next thing the game asks of its host (see core/port.blood), or null. One with an id is
   * answered through `answer`, at once or later.
   */
  ask() {
    if (!this.x.jm_ask || !this.x.jm_state(this.h, 9)) return null;
    const b = this.m.collect((p, n) => this.x.jm_ask(this.h, p, n), 1024);
    const d = new DataView(b.buffer);
    if (b.length < 20) return null;
    const n = d.getUint32(16, true);
    return {
      id: d.getUint32(0, true),
      what: d.getUint32(4, true),
      a: d.getInt32(8, true),
      b: d.getInt32(12, true),
      name: text(b.subarray(20, 20 + n)),
      data: b.subarray(20 + n),
    };
  }
  /** Status 0 or more when it went well; -1 failed, -2 no such thing, -3 the player refused. */
  answer(id, status, data) {
    this.m.lend(data, (p, n) => this.x.jm_answer(this.h, id, status, p, n));
  }
}
