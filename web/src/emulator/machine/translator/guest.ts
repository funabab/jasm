import {
  ABOUT_BUILT_IN,
  ABOUT_INTERFACE_SHAPE,
  ABOUT_METHOD_AT,
  SET_BUDGET,
  SET_TRANSLATION,
  type Abi,
} from '../abi.ts';
import { GUEST_BYTES, M_CODE, OPCODE_MASK, R_LEFT } from './guest-layout.ts';
import { HOT } from './opcodes.ts';

const GUEST_WORDS = GUEST_BYTES >> 2;
const SEARCH_MARK = 0x4a49547e;
const CONFIRMING_MARK = 0x13579bdf;

export class Guest {
  readonly core: Abi;
  readonly machine: bigint;
  words: Uint32Array = new Uint32Array(0);
  base = -1;
  #buffer: ArrayBuffer | null = null;

  constructor(core: Abi, machine: bigint) {
    this.core = core;
    this.machine = machine;
    this.refresh();
  }

  refresh(): void {
    const { buffer } = this.core.memory;
    if (this.#buffer === buffer) return;
    this.#buffer = buffer;
    if (this.base < 0) this.base = this.#findBase(new Uint32Array(buffer));
    this.words = new Uint32Array(buffer, this.base, GUEST_WORDS);
  }

  #findBase(all: Uint32Array): number {
    const mark = (value: number) => this.core.jm_set(this.machine, SET_BUDGET, value);
    const last = all.length - GUEST_WORDS;
    const candidates: number[] = [];
    mark(SEARCH_MARK);
    for (let i = 0; i <= last; i += 2) if (all[i + (R_LEFT >> 2)] === SEARCH_MARK) candidates.push(i);
    mark(CONFIRMING_MARK);
    const found = candidates.filter((i) => all[i + (R_LEFT >> 2)] === CONFIRMING_MARK).pop();
    if (found === undefined) throw new Error('guest memory not found');
    return found * 4;
  }

  read(address: number): number {
    return this.words[address >> 2]!;
  }

  write(address: number, value: number): void {
    this.words[address >> 2] = value;
  }

  opcodeAt(address: number): number {
    return this.read(address) & OPCODE_MASK;
  }

  skipHotMark(address: number): number {
    return this.opcodeAt(address) === HOT ? this.read(address + 4) : address;
  }

  codeOf(method: number): number {
    const address = this.read(method + M_CODE);
    return address && this.skipHotMark(address);
  }

  methodAt(address: number): number {
    return this.core.jm_about(this.machine, ABOUT_METHOD_AT, address, 0) >>> 0;
  }

  shapeOfInterfaceMethod(selector: number): number {
    return this.core.jm_about(this.machine, ABOUT_INTERFACE_SHAPE, selector, 0);
  }

  builtInKind(nativeId: number): number {
    return this.core.jm_about(this.machine, ABOUT_BUILT_IN, nativeId, 0);
  }

  enableTranslation(level: number): void {
    this.core.jm_set(this.machine, SET_TRANSLATION, level);
  }
}
