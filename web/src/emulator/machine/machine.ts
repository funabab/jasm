// The emulator core: a thin wrapper over the WebAssembly exports of `wasm/abi.blood`.
// Works in a page, a worker and Node alike.
import { Jit } from './jit.ts';
import { isAbi } from './abi.ts';
import type { Abi } from './abi.ts';
import type { Deed } from '../player/phone-screen-state.ts';
import type { Ask, OpenerJob, OpenerResult, Start } from '../messages.ts';

export type Bytes = Uint8Array<ArrayBuffer>;
/** The module, or what to make it from. */
export type Core = WebAssembly.Module | ArrayBuffer;
type Source = Core | Response;

let module: WebAssembly.Module | undefined; // compiled once; every game gets an instance and memory of its own
// Safari before 18 ends the page when two instances of one module have memories of different kinds
// (WebKit's jitCompileSIMDFunction), and it gives the faster kind to four at a time only. There
// every instance is made from a module of its own, compiled from `bytes`. `URL.parse` came with 18.
const ALONE = typeof URL.parse !== 'function' && /AppleWebKit\/6/.test(globalThis.navigator?.userAgent ?? '');
let bytes: ArrayBuffer | undefined;

/** Compiles the module. `source` is a Response, a promise of one, bytes, or a module compiled elsewhere. */
export async function load(source: Source | Bytes | Promise<Source>): Promise<void> {
  if (module || bytes) return;
  const from = await source;
  if (from instanceof WebAssembly.Module) module = from;
  else if (ALONE) {
    const all = from instanceof Response ? await from.arrayBuffer() : new Uint8Array(from).buffer;
    module = await WebAssembly.compile(all);
    bytes = all;
  } else module = await (from instanceof Response ? WebAssembly.compileStreaming(from) : WebAssembly.compile(from));
}
/** The module once it is loaded, or what to make it from, for handing it to a worker. */
export const loaded = (): Core | undefined => bytes ?? module;
/** The module for one more instance. */
function another(): WebAssembly.Module {
  const m = module ?? (bytes && new WebAssembly.Module(bytes));
  if (!m) throw new Error('the emulator is not here yet');
  if (bytes) module = undefined;
  return m;
}

class Memory {
  readonly x: Abi;
  constructor() {
    const x = new WebAssembly.Instance(another(), {}).exports;
    if (!isAbi(x)) throw new Error('this module is not the emulator');
    this.x = x;
    x.__wasm_call_ctors();
  }
  /** What the module has now; growing gives it another buffer. */
  get all(): ArrayBuffer {
    const { buffer } = this.x.memory;
    if (!(buffer instanceof ArrayBuffer)) throw new Error('its memory is shared');
    return buffer;
  }
  bytes(at: number, n: number): Bytes {
    return new Uint8Array(this.all, at, n);
  }
  /** Runs `f(ptr, len)` with `data` copied into the module. */
  lend<T>(data: ArrayBuffer | ArrayBufferView | null | undefined, f: (at: number, size: number) => T): T {
    const n = data?.byteLength ?? 0;
    if (!data || !n) return f(8, 0);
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
  collect(f: (at: number, room: number) => number, room = 256): Bytes {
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
const text = (b: Bytes) => new TextDecoder().decode(b);

// A snapshot leaves out the pages that hold nothing, which is most of a machine: 'JSNP', the
// page count, then for every run of used pages its first page, its length and the bytes.
const PAGE = 4096;
const MAGIC = 0x504e534a;
const isPacked = (b: Bytes) =>
  b.length >= 8 && b.byteOffset % 4 === 0 && new Uint32Array(b.buffer, b.byteOffset, 1)[0] === MAGIC;
function pack(all: Bytes): Bytes {
  const words = new Uint32Array(all.buffer, all.byteOffset, all.length >> 2);
  const pages = all.length / PAGE;
  const per = PAGE / 4;
  const runs: [page: number, pages: number][] = [];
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
function unpack(b: Bytes, all: Bytes, had: number) {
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
export function probe(jar: ArrayBuffer | Bytes): { manifest: string; icon: Bytes; screen: string } {
  const m = new Memory();
  return m.lend(jar, (p, n) => ({
    manifest: text(m.collect((q, k) => m.x.jm_probe(p, n, 0, q, k), 2048)),
    icon: m.collect((q, k) => m.x.jm_probe(p, n, 1, q, k), 8192),
    screen: text(m.collect((q, k) => m.x.jm_probe(p, n, 2, q, k), 16)),
  }));
}

const SOUND = 44100 * 8; // room for a second of it
/** Where a machine is in its memory: the game, its picture and its sound. */
interface Place {
  width: number;
  height: number;
  h: bigint;
  px: number;
  sound: number;
}
/** A machine at rest. `memory` is without the pages that hold nothing. */
export interface Snapshot extends Place {
  memory: Bytes;
}
function begin(m: Memory, o: Start): Place {
  const { x } = m;
  const attrs = new TextEncoder().encode(o.attrs ?? '');
  const h = m.lend(o.jar, (jp, jn) =>
    m.lend(o.save, (sp, sn) =>
      m.lend(attrs, (ap, an) => x.jm_open(jp, jn, o.width, o.height, o.now, o.zone ?? 0, sp, sn, ap, an)),
    ),
  );
  const px = x.blood_alloc(o.width * o.height * 4, 16);
  return { width: o.width, height: o.height, h, px, sound: x.blood_alloc(SOUND, 16) };
}
function bringBack(m: Memory, s: Snapshot): Place {
  const had = m.all.byteLength;
  const packed = isPacked(s.memory);
  const size = packed ? sizeOf(s) : s.memory.length;
  if (size > had) m.x.memory.grow(Math.ceil((size - had) / 65536));
  const all = new Uint8Array(m.all);
  if (packed) unpack(s.memory, all, had);
  else all.set(s.memory);
  return s;
}
/** The bytes a packed snapshot is of. */
const sizeOf = (s: Snapshot) => new DataView(s.memory.buffer, s.memory.byteOffset).getUint32(4, true) * PAGE;

/** One game. It is gone after `close`, and must not be asked for anything then. */
export class Machine implements Place {
  width: number;
  height: number;
  h: bigint;
  px: number;
  sound: number;
  /** The picture's bytes. */
  size: number;
  #m: Memory | null;
  /** What translates its code; null for one that is only interpreted. */
  jit: Jit | null | undefined;
  /** The picture given last, and whether the module knows that it was. */
  #shown: Bytes | null = null;
  #stale: boolean;
  /** Opens a game, or brings one back from a snapshot. */
  constructor(o: Start | Snapshot) {
    const m = new Memory();
    this.#m = m;
    this.#stale = 'memory' in o;
    const at = 'memory' in o ? bringBack(m, o) : begin(m, o);
    this.width = at.width;
    this.height = at.height;
    this.h = at.h;
    this.px = at.px;
    this.sound = at.sound;
    this.size = at.width * at.height * 4;
  }
  get m(): Memory {
    if (!this.#m) throw new Error('this machine is closed');
    return this.#m;
  }
  get x(): Abi {
    return this.m.x;
  }
  /** All of the module's memory as it is now. */
  get memory(): ArrayBuffer {
    return this.m.all;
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
   */
  static open(o: Start): Promise<Machine> {
    const here = () => {
      const m = new Machine(o);
      m.move();
      return m;
    };
    if (typeof Worker === 'undefined') return Promise.resolve().then(here);
    return new Promise((ok, no) => {
      let w: Worker | undefined;
      let done = false;
      const end = (f: () => Machine) => {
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
        w = new Worker(new URL('../workers/snapshot-worker.ts', import.meta.url), { type: 'module' });
      } catch {
        end(here);
        return;
      }
      w.onmessage = ({ data }: MessageEvent<OpenerResult>) => {
        const { machine } = data;
        end(machine ? () => Machine.#fresh(machine) : here);
      };
      w.onerror = (e) => {
        e.preventDefault?.();
        end(here);
      };
      const job: OpenerJob = { core: loaded(), game: o };
      w.postMessage(job);
    });
  }
  /** One brought back whose picture nobody has seen yet, so that the module knows best whether it is new. */
  static #fresh(s: Snapshot): Machine {
    const it = new Machine(s);
    it.#stale = false;
    return it;
  }
  /** Moves the machine into a new instance, leaving its empty pages behind. */
  move(): void {
    const s = this.snapshot();
    const m = new Memory();
    bringBack(m, s);
    this.#m = m;
    this.jit = undefined;
    this.#stale = false;
  }
  /** The whole machine as it stands, without its empty pages. Only the build that made a snapshot can bring it back. */
  snapshot(): Snapshot {
    const { width, height, h, px, sound } = this;
    return { width, height, h, px, sound, memory: pack(new Uint8Array(this.memory)) };
  }
  static restore(s: Snapshot): Machine {
    return new Machine(s);
  }
  /** Makes this machine what `s` says, in the memory it has; null when that is too small. For one that is thrown away again and again (letters.ts). */
  refill(s: Snapshot): this | null {
    if (!isPacked(s.memory)) return null;
    const all = new Uint8Array(this.memory);
    if (sizeOf(s) > all.length) return null;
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
    this.width = s.width;
    this.height = s.height;
    this.h = s.h;
    this.px = s.px;
    this.sound = s.sound;
    this.size = s.width * s.height * 4;
    this.#stale = true;
    return this;
  }
  /** Has the interpreter do everything, for a machine that runs only for a moment. */
  still(): void {
    this.jit = null;
    this.x.jm_set(this.h, 4, 0);
  }
  /** Lets go of the instance; the browser frees its memory. */
  close(): void {
    this.#m = this.jit = null;
  }
  /** Runs up to `now`; answers how many milliseconds the game can wait. */
  advance(now: number, budget: number): number {
    const { x } = this;
    if (this.jit === undefined) this.jit = Machine.jit ? new Jit(x, this.h, Machine.jit === 'all') : null;
    let wait = x.jm_advance(this.h, now, budget);
    while (wait === -1 && this.jit) wait = this.jit.go();
    return wait;
  }
  /** Whether to translate code that runs often to WebAssembly (jit.ts) rather than interpret it. The game does the same either way. 'all' does not wait to see, which is for tests. */
  static jit: boolean | 'all' = true;
  /** The screen as BGRA bytes, copied into `out` or into a new array. */
  pixels(out: Bytes = new Uint8Array(this.size)): Bytes {
    this.x.jm_pixels(this.h, this.px, this.size);
    out.set(this.m.bytes(this.px, this.size));
    return out;
  }
  /**
   * The screen as BGRA bytes when it differs from what this call gave last, else null. The array
   * is the machine's own and is written over by the next call.
   */
  picture(): Bytes | null {
    if (this.#stale) {
      const all = this.m.bytes(this.px, 1);
      all[0] = ~(all[0] ?? 0);
      this.#stale = false;
    } // brought back from a snapshot: the host has shown nothing yet
    if (!this.x.jm_frame(this.h, this.px, this.size) && this.#shown) return null;
    this.#shown ??= new Uint8Array(this.size);
    this.#shown.set(this.m.bytes(this.px, this.size));
    return this.#shown;
  }
  /** `down` 2 says that `code` is a character from a real keyboard, not a key of the phone. */
  key(code: number, down: boolean | number): void {
    this.x.jm_key(this.h, code, +down);
  }
  pointer(x: number, y: number, what: number): void {
    this.x.jm_pointer(this.h, x | 0, y | 0, what);
  }
  /** Interleaved stereo floats at 44100 Hz made since the last call; null while the game is silent. */
  audio(): Float32Array<ArrayBuffer> | null {
    const n = this.x.jm_audio(this.h, this.sound, SOUND);
    return n ? new Float32Array(this.memory, this.sound, n >> 2).slice() : null;
  }
  /** Whether the game is making sound, which has to be fetched steadily. */
  get sounding(): boolean {
    return this.x.jm_state(this.h, 8) !== 0;
  }
  get frame(): number {
    return this.x.jm_state(this.h, 0);
  }
  get ended(): boolean {
    return this.x.jm_state(this.h, 1) !== 0;
  }
  get vibrate(): number {
    return this.x.jm_state(this.h, 2);
  }
  get typing(): boolean {
    return this.x.jm_state(this.h, 3) !== 0;
  }
  get unsaved(): boolean {
    return this.x.jm_state(this.h, 4) !== 0;
  }
  get heapKB(): number {
    return this.x.jm_state(this.h, 5);
  }
  /** Gathers the sizes the game draws at, for size.ts. */
  set watch(on: boolean) {
    this.x.jm_set(this.h, 6, on ? 1 : 0);
  }
  /** What was gathered, six numbers for each: see `note` in core/nat_lcdui.blood. */
  get seen(): Int32Array {
    return Int32Array.from({ length: this.x.jm_state(this.h, 12) }, (_, i) => this.x.jm_state(this.h, 1000 + i));
  }
  /** Next track to decode outside, 0 for none. */
  get foreign(): number {
    return this.x.jm_state(this.h, 7);
  }
  track(t: number): Bytes {
    return this.m.collect((p, n) => this.x.jm_track(this.h, t, p, n), 65536);
  }
  fill(t: number, samples: Int16Array, channels: number, rate: number): void {
    this.m.lend(samples, (p, n) => this.x.jm_track_fill(this.h, t, p, n, channels, rate));
  }
  /** Whose key codes the game expects: 0 Nokia, 1 Siemens, 2 Motorola. */
  set maker(n: number) {
    this.x.jm_set(this.h, 1, n);
  }
  set frameMs(ms: number) {
    this.x.jm_set(this.h, 0, ms);
  }
  /** The player left the game (true) or came back: it is paused and resumed as by a phone call. */
  set aside(on: boolean) {
    this.x.jm_set(this.h, 2, on ? 1 : 0);
  }
  say(what: number): string {
    return text(this.m.collect((p, n) => this.x.jm_text(this.h, what, p, n)));
  }
  get fault(): string {
    return this.say(0);
  }
  get log(): string {
    return this.say(1);
  }
  get url(): string {
    return this.say(2);
  }
  get softKeys(): [left: string, right: string] {
    return [this.say(3), this.say(4)];
  }
  /** Changes when the phone's own screen may have; 0 while the host has none to show. */
  get faced(): number {
    return this.x.jm_state(this.h, 11);
  }
  /** What is on the phone's own screen, as JSON (docs/ports.md). */
  get face(): string {
    return text(this.m.collect((p, n) => this.x.jm_screen(this.h, p, n), 2048));
  }
  /** The pixels of an image the screen names, as BGRA bytes. */
  image(i: number, size: number): Bytes {
    return this.m.collect((p, n) => this.x.jm_image(this.h, i, p, n), Math.max(size, 16));
  }
  /** What the player did on it. */
  act({ id, what, item, value, text: t }: Deed): void {
    this.m.lend(t === undefined ? null : new TextEncoder().encode(t), (p, n) =>
      this.x.jm_act(this.h, id, what, item, value, p, n),
    );
  }
  save(): Bytes {
    return this.m.collect((p, n) => this.x.jm_save(this.h, p, n), 65536);
  }
  /** What this build can do with a host's help, as bits: 1 HTTP, 2 sockets, 4 files, 8 a camera, 16 Bluetooth, 32 the phone's own screens. */
  get built(): number {
    return this.x.jm_state(this.h, 10);
  }
  /** What the host does for the game, as the same bits. Set once a machine is opened or brought back. */
  set can(bits: number) {
    this.x.jm_set(this.h, 3, bits);
  }
  /**
   * The next thing the game asks of its host (see core/port.blood), or null. One with an id is
   * answered through `answer`, at once or later.
   */
  ask(): (Ask & { data: Bytes }) | null {
    if (!this.x.jm_state(this.h, 9)) return null;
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
  answer(id: number, status: number, data?: Bytes | null): void {
    this.m.lend(data, (p, n) => this.x.jm_answer(this.h, id, status, p, n));
  }
}
