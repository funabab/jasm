import type { Bytes } from '../../shared/bytes.ts';
import { startSnapshotWorker } from '../files/snapshot-file.ts';
import type { HostRequest, MachineOptions, SnapshotJob, SnapshotResult } from '../messages.ts';
import type { PhoneScreenAction } from '../player/phone-screen-state.ts';
import {
  PROBE_ICON,
  PROBE_MANIFEST,
  PROBE_SCREEN,
  SET_ASIDE,
  SET_FRAME_MS,
  SET_HOST_FEATURES,
  SET_KEY_MAKER,
  SET_TRANSLATION,
  SET_WATCH_SIZES,
  STATE_ENDED,
  STATE_FIRST_SIZE_SEEN,
  STATE_FOREIGN_TRACK,
  STATE_FRAME,
  STATE_HEAP_KB,
  STATE_REQUESTS,
  STATE_SCREEN_VERSION,
  STATE_SIZES_SEEN,
  STATE_SOUNDING,
  STATE_TYPING,
  STATE_UNSAVED,
  STATE_VIBRATION,
  TEXT_FAULT,
  TEXT_LEFT_KEY,
  TEXT_LOG,
  TEXT_RIGHT_KEY,
  TEXT_URL,
} from './abi.ts';
import { CoreMemory, decodeText } from './core-memory.ts';
import { clearUsedPages, unpackedSize, unpackIntoZeros, type Place, type Snapshot } from './snapshot.ts';
import { openGame, placeOf, restoreInto, SOUND_BYTES, takeSnapshot } from './opened-game.ts';
import { Translator } from './translator/translator.ts';

export type CoreSource = WebAssembly.Module | ArrayBuffer;
type Download = CoreSource | Response;

const REQUEST_HEADER = 20;
const HAS_HOT_CODE = -1;

const isSafariBefore18 =
  typeof URL.parse !== 'function' && /AppleWebKit\/6/.test(globalThis.navigator?.userAgent ?? '');
const needsModulePerInstance = isSafariBefore18;
let compiledModule: WebAssembly.Module | undefined;
let moduleBytes: ArrayBuffer | undefined;

export async function loadCore(source: Download | Bytes | Promise<Download>): Promise<void> {
  if (loadedCore()) return;
  const core = await source;
  if (core instanceof WebAssembly.Module) compiledModule = core;
  else if (needsModulePerInstance) {
    const bytes = core instanceof Response ? await core.arrayBuffer() : new Uint8Array(core).buffer;
    compiledModule = await WebAssembly.compile(bytes);
    moduleBytes = bytes;
  } else compiledModule = await compile(core);
}

async function compile(core: Response | ArrayBuffer | Bytes): Promise<WebAssembly.Module> {
  if (!(core instanceof Response)) return WebAssembly.compile(core);
  const canStream = core.headers.get('content-type')?.startsWith('application/wasm');
  return canStream ? WebAssembly.compileStreaming(core) : WebAssembly.compile(await core.arrayBuffer());
}

export const loadedCore = (): CoreSource | undefined => moduleBytes ?? compiledModule;

function newMemory(): CoreMemory {
  const module = compiledModule ?? (moduleBytes && new WebAssembly.Module(moduleBytes));
  if (!module) throw new Error('the emulator is not here yet');
  if (moduleBytes) compiledModule = undefined;
  return new CoreMemory(module);
}

export function probeJar(jar: ArrayBuffer | Bytes): { manifest: string; icon: Bytes; screen: string } {
  const memory = newMemory();
  return memory.lend(jar, (address, size) => {
    const probe = (what: number, room: number) =>
      memory.collect((out, outSize) => memory.core.jm_probe(address, size, what, out, outSize), room);
    return {
      manifest: decodeText(probe(PROBE_MANIFEST, 2048)),
      icon: probe(PROBE_ICON, 8192),
      screen: decodeText(probe(PROBE_SCREEN, 16)),
    };
  });
}

function openInWorker(options: MachineOptions): Promise<Snapshot | undefined> {
  return new Promise((resolve) => {
    let worker: Worker;
    try {
      worker = startSnapshotWorker();
    } catch {
      resolve(undefined);
      return;
    }
    const finish = (snapshot?: Snapshot) => {
      worker.terminate();
      resolve(snapshot);
    };
    worker.onmessage = ({ data }: MessageEvent<SnapshotResult>) => finish(data.machine);
    worker.onerror = (event) => {
      event.preventDefault?.();
      finish();
    };
    const job: SnapshotJob = { core: loadedCore(), game: options };
    worker.postMessage(job);
  });
}

export class Machine {
  static translation: boolean | 'all' = true;
  translator: Translator | null | undefined;
  #place: Place;
  #openMemory: CoreMemory | null;
  #lastPicture: Bytes | null = null;
  #mustReportPicture: boolean;

  constructor(source: MachineOptions | Snapshot) {
    const memory = newMemory();
    const isRestored = 'memory' in source;
    this.#openMemory = memory;
    this.#mustReportPicture = isRestored;
    this.#place = isRestored ? restoreInto(memory, source) : openGame(memory, source);
  }

  static async open(options: MachineOptions): Promise<Machine> {
    const snapshot = typeof Worker === 'undefined' ? undefined : await openInWorker(options);
    const machine = new Machine(snapshot ?? new Machine(options).snapshot());
    machine.#mustReportPicture = false;
    return machine;
  }

  static restore(snapshot: Snapshot): Machine {
    return new Machine(snapshot);
  }

  restoreInPlace(snapshot: Snapshot): this | null {
    const all = new Uint8Array(this.#memory.buffer);
    if (unpackedSize(snapshot) > all.length) return null;
    clearUsedPages(all);
    unpackIntoZeros(snapshot, all);
    this.#place = placeOf(snapshot);
    this.#mustReportPicture = true;
    return this;
  }

  snapshot(): Snapshot {
    return takeSnapshot(this.#memory, this.#place);
  }

  close(): void {
    this.#openMemory = null;
    this.translator = null;
  }

  get #memory(): CoreMemory {
    if (!this.#openMemory) throw new Error('this machine is closed');
    return this.#openMemory;
  }

  get memory(): ArrayBuffer {
    return this.#memory.buffer;
  }

  get width(): number {
    return this.#place.width;
  }

  get height(): number {
    return this.#place.height;
  }

  get pictureBytes(): number {
    return this.width * this.height * 4;
  }

  advance(now: number, budget: number): number {
    const { core } = this.#memory;
    const { h } = this.#place;
    if (this.translator === undefined)
      this.translator = Machine.translation ? new Translator(core, h, Machine.translation === 'all') : null;
    let wait = core.jm_advance(h, now, budget);
    while (wait === HAS_HOT_CODE && this.translator) wait = this.translator.runHotCode();
    return wait;
  }

  interpretOnly(): void {
    this.translator = null;
    this.#set(SET_TRANSLATION, 0);
  }

  #set(setting: number, value: number): void {
    this.#memory.core.jm_set(this.#place.h, setting, value);
  }

  #state(what: number): number {
    return this.#memory.core.jm_state(this.#place.h, what);
  }

  #text(what: number): string {
    return decodeText(this.#collect((h, out, room) => this.#memory.core.jm_text(h, what, out, room)));
  }

  #collect(write: (h: bigint, out: number, room: number) => number, room?: number): Bytes {
    return this.#memory.collect((out, outRoom) => write(this.#place.h, out, outRoom), room);
  }

  pixels(out: Bytes = new Uint8Array(this.pictureBytes)): Bytes {
    const { h, px } = this.#place;
    this.#memory.core.jm_pixels(h, px, this.pictureBytes);
    out.set(this.#memory.bytesAt(px, this.pictureBytes));
    return out;
  }

  changedPicture(): Bytes | null {
    const { h, px } = this.#place;
    if (this.#mustReportPicture) {
      const firstByte = this.#memory.bytesAt(px, 1);
      firstByte[0] = ~(firstByte[0] ?? 0);
      this.#mustReportPicture = false;
    }
    const isChanged = this.#memory.core.jm_frame(h, px, this.pictureBytes) !== 0;
    if (!isChanged && this.#lastPicture) return null;
    this.#lastPicture ??= new Uint8Array(this.pictureBytes);
    this.#lastPicture.set(this.#memory.bytesAt(px, this.pictureBytes));
    return this.#lastPicture;
  }

  audio(): Float32Array<ArrayBuffer> | null {
    const { h, sound } = this.#place;
    const size = this.#memory.core.jm_audio(h, sound, SOUND_BYTES);
    return size ? new Float32Array(this.#memory.buffer, sound, size >> 2).slice() : null;
  }

  key(code: number, down: boolean | number): void {
    this.#memory.core.jm_key(this.#place.h, code, +down);
  }

  pointer(x: number, y: number, what: number): void {
    this.#memory.core.jm_pointer(this.#place.h, x | 0, y | 0, what);
  }

  get isSounding(): boolean {
    return this.#state(STATE_SOUNDING) !== 0;
  }

  get frame(): number {
    return this.#state(STATE_FRAME);
  }

  get hasEnded(): boolean {
    return this.#state(STATE_ENDED) !== 0;
  }

  takeVibrationMs(): number {
    return this.#state(STATE_VIBRATION);
  }

  get isTyping(): boolean {
    return this.#state(STATE_TYPING) !== 0;
  }

  get hasUnsavedData(): boolean {
    return this.#state(STATE_UNSAVED) !== 0;
  }

  get heapKB(): number {
    return this.#state(STATE_HEAP_KB);
  }

  set watchesSizes(isWatching: boolean) {
    this.#set(SET_WATCH_SIZES, +isWatching);
  }

  get sizesSeen(): Int32Array {
    return Int32Array.from({ length: this.#state(STATE_SIZES_SEEN) }, (_, i) => this.#state(STATE_FIRST_SIZE_SEEN + i));
  }

  set keyMaker(maker: number) {
    this.#set(SET_KEY_MAKER, maker);
  }

  set frameMs(ms: number) {
    this.#set(SET_FRAME_MS, ms);
  }

  set isAside(isAside: boolean) {
    this.#set(SET_ASIDE, +isAside);
  }

  set hostFeatures(bits: number) {
    this.#set(SET_HOST_FEATURES, bits);
  }

  get fault(): string {
    return this.#text(TEXT_FAULT);
  }

  get log(): string {
    return this.#text(TEXT_LOG);
  }

  get url(): string {
    return this.#text(TEXT_URL);
  }

  get softKeys(): [left: string, right: string] {
    return [this.#text(TEXT_LEFT_KEY), this.#text(TEXT_RIGHT_KEY)];
  }

  get nextForeignTrack(): number {
    return this.#state(STATE_FOREIGN_TRACK);
  }

  trackData(track: number): Bytes {
    return this.#collect((h, out, room) => this.#memory.core.jm_track(h, track, out, room), 65536);
  }

  fillTrack(track: number, samples: Int16Array, channels: number, rate: number): void {
    this.#memory.lend(samples, (address, size) =>
      this.#memory.core.jm_track_fill(this.#place.h, track, address, size, channels, rate),
    );
  }

  get screenVersion(): number {
    return this.#state(STATE_SCREEN_VERSION);
  }

  get screenJson(): string {
    return decodeText(this.#collect((h, out, room) => this.#memory.core.jm_screen(h, out, room), 2048));
  }

  screenImage(image: number, size: number): Bytes {
    return this.#collect((h, out, room) => this.#memory.core.jm_image(h, image, out, room), Math.max(size, 16));
  }

  actOnScreen({ id, what, item, value, text }: PhoneScreenAction): void {
    this.#memory.lend(text === undefined ? null : new TextEncoder().encode(text), (address, size) =>
      this.#memory.core.jm_act(this.#place.h, id, what, item, value, address, size),
    );
  }

  save(): Bytes {
    return this.#collect((h, out, room) => this.#memory.core.jm_save(h, out, room), 65536);
  }

  nextRequest(): (HostRequest & { data: Bytes }) | null {
    if (!this.#state(STATE_REQUESTS)) return null;
    const bytes = this.#collect((h, out, room) => this.#memory.core.jm_ask(h, out, room), 1024);
    if (bytes.length < REQUEST_HEADER) return null;
    const view = new DataView(bytes.buffer);
    const dataAt = REQUEST_HEADER + view.getUint32(16, true);
    return {
      id: view.getUint32(0, true),
      what: view.getUint32(4, true),
      a: view.getInt32(8, true),
      b: view.getInt32(12, true),
      name: decodeText(bytes.subarray(REQUEST_HEADER, dataAt)),
      data: bytes.subarray(dataAt),
    };
  }

  answer(id: number, status: number, data?: Bytes | null): void {
    this.#memory.lend(data, (address, size) => this.#memory.core.jm_answer(this.#place.h, id, status, address, size));
  }
}
