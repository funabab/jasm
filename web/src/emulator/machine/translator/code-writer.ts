import {
  FIXED_LOCALS,
  LOCAL_FRAME_POINTER,
  LOCAL_RESUME_AT,
  PARAM_ARGUMENTS,
  PARAMETERS,
  DIRECT_ARGUMENTS,
} from './calling-convention.ts';
import type { Guest } from './guest.ts';
import { DOUBLE, FLOAT, IN_MEMORY, INT, isHighHalf, isLowHalf, LONG } from './forms.ts';
import { FIELD_PAIR, STATIC_PAIR, type Value } from './known-values.ts';
import { established, type Block, type Instruction, type Routine } from './routine.ts';
import * as Wasm from './wasm-opcodes.ts';
import { appendSigned, appendSignedBig, appendUnsigned } from './wasm-encoding.ts';
import { hasWord, type WordSet } from './word-set.ts';

const TYPE_OF_FORM = [0, Wasm.TYPE_I32, Wasm.TYPE_F32, Wasm.TYPE_I64, 0, Wasm.TYPE_F64];
const LOAD_OF_FORM = [0, Wasm.I32_LOAD, Wasm.F32_LOAD, Wasm.I64_LOAD, 0, Wasm.F64_LOAD];
const STORE_OF_FORM = [0, Wasm.I32_STORE, Wasm.F32_STORE, Wasm.I64_STORE, 0, Wasm.F64_STORE];
const FORMS = 8;
const WORD_ALIGNMENT = 2;

type HeldWord = [word: number, form: number];
type Label = Block | number | null;
interface Exit {
  unsaved: HeldWord[];
  isAfterCallee: boolean;
  number: number;
}

export class CodeWriter {
  readonly guest: Guest;
  readonly routine: Routine;
  readonly functionOf: (method: number) => number;
  readonly values: Value[];
  out: number[] = [];
  forms: Uint8Array;
  dirty: Uint8Array;
  liveOnLeaving: WordSet | undefined = undefined;
  isRehearsal = true;
  hasCalls = false;
  readonly localTypes = [...FIXED_LOCALS];
  readonly exits = new Map<string, Exit>();
  readonly #labels: Label[] = [];
  readonly #wordLocals = new Map<number, number>();

  constructor(guest: Guest, routine: Routine, values: Value[], functionOf: (method: number) => number) {
    this.guest = guest;
    this.routine = routine;
    this.values = values;
    this.functionOf = functionOf;
    this.forms = new Uint8Array(routine.wordCount);
    this.dirty = new Uint8Array(routine.wordCount);
    if (routine.isMethodStart)
      for (let i = 0; i < DIRECT_ARGUMENTS; i++) this.#wordLocals.set(i * FORMS + INT, PARAM_ARGUMENTS + i);
  }

  constant(value: number): void {
    this.out.push(Wasm.I32_CONST);
    appendSigned(this.out, value);
  }

  pushMachine(): void {
    this.out.push(Wasm.I64_CONST);
    appendSignedBig(this.out, BigInt.asIntN(64, this.guest.machine));
  }

  guestOffset(offset: number, alignment = WORD_ALIGNMENT): void {
    this.out.push(alignment);
    appendUnsigned(this.out, this.guest.base + offset);
  }

  #frameOffset(word: number): void {
    this.out.push(WORD_ALIGNMENT);
    appendUnsigned(this.out, word * 4);
  }

  storeInFrame(word: number, form: number): void {
    this.out.push(STORE_OF_FORM[form]!);
    this.#frameOffset(word);
  }

  load(form: number, offset: number): void {
    this.out.push(LOAD_OF_FORM[form]!);
    this.guestOffset(offset);
  }

  loadFrom(address: number): void {
    this.out.push(Wasm.I32_CONST, 0);
    this.load(INT, address);
  }

  store(form: number, offset: number): void {
    this.out.push(STORE_OF_FORM[form]!);
    this.guestOffset(offset);
  }

  storeLocalAt(address: number, local: number): void {
    this.out.push(Wasm.I32_CONST, 0, Wasm.LOCAL_GET, local, Wasm.I32_STORE);
    this.guestOffset(address);
  }

  open(opcode: typeof Wasm.BLOCK | typeof Wasm.LOOP | typeof Wasm.IF, label: Label = null): void {
    this.out.push(opcode, Wasm.NO_RESULT);
    this.#labels.push(label);
  }

  close(): void {
    this.out.push(Wasm.END);
    this.#labels.pop();
  }

  depthOf(label: Block | number): number {
    return this.#labels.length - 1 - this.#labels.lastIndexOf(label);
  }

  setResumeAddress(address: number): void {
    this.constant(address);
    this.out.push(Wasm.LOCAL_SET, LOCAL_RESUME_AT);
  }

  leaveIf(isAfterCallee = false): void {
    this.out.push(Wasm.BR_IF);
    appendUnsigned(
      this.out,
      this.isRehearsal ? 0 : this.exitDepth(this.unsavedWords(established(this.liveOnLeaving)), isAfterCallee),
    );
  }

  leave(address: number, live: WordSet): void {
    this.setResumeAddress(address);
    this.out.push(Wasm.BR);
    appendUnsigned(this.out, this.exitDepth(this.unsavedWords(live)));
  }

  exitDepth(unsaved: HeldWord[], isAfterCallee = false): number {
    const name = `${isAfterCallee}${unsaved.join()}`;
    let exit = this.exits.get(name);
    if (!exit) this.exits.set(name, (exit = { unsaved, isAfterCallee, number: this.exits.size }));
    return this.#labels.length + exit.number;
  }

  saveUnsavedWords(): void {
    if (!this.isRehearsal)
      for (const [word, form] of this.unsavedWords(established(this.liveOnLeaving))) this.save(word, form);
  }

  unsavedWords(live: WordSet): HeldWord[] {
    const unsaved: HeldWord[] = [];
    for (let word = 0; word < this.routine.wordCount; word++) {
      if (!this.dirty[word] || !hasWord(live, word)) continue;
      const form = this.forms[word]!;
      if (!isHighHalf(form)) unsaved.push([word, form]);
      else if (unsaved.at(-1)?.[0] !== word - 1) unsaved.push([word - 1, form - 1]);
    }
    return unsaved;
  }

  pushEmptyAnswer(): void {
    const { isMethodStart, resultWords } = this.routine;
    this.out.push(Wasm.I32_CONST, 0);
    if (isMethodStart && resultWords) this.out.push(resultWords === 1 ? Wasm.I32_CONST : Wasm.I64_CONST, 0);
  }

  localOf(word: number, form: number): number {
    const name = word * FORMS + form;
    let local = this.#wordLocals.get(name);
    if (local === undefined) {
      if (this.isRehearsal) return 0;
      local = this.#addLocal(TYPE_OF_FORM[form]!);
      this.#wordLocals.set(name, local);
    }
    return local;
  }

  #addLocal(type: number): number {
    return PARAMETERS + this.localTypes.push(type) - 1;
  }

  #pushLocal(word: number, form: number): void {
    this.out.push(Wasm.LOCAL_GET);
    appendUnsigned(this.out, this.localOf(word, form));
  }

  popIntoLocal(word: number, form: number): void {
    this.out.push(Wasm.LOCAL_SET);
    appendUnsigned(this.out, this.localOf(word, form));
  }

  fetch(word: number, form: number): void {
    const local = this.localOf(word, form);
    this.out.push(Wasm.LOCAL_GET, LOCAL_FRAME_POINTER, LOAD_OF_FORM[form]!);
    this.#frameOffset(word);
    this.out.push(Wasm.LOCAL_SET);
    appendUnsigned(this.out, local);
    this.hold(word, form, 0);
  }

  save(word: number, form: number): void {
    if (form === IN_MEMORY) return;
    if (isHighHalf(form)) {
      word--;
      form--;
    }
    this.out.push(Wasm.LOCAL_GET, LOCAL_FRAME_POINTER);
    this.#pushLocal(word, form);
    this.storeInFrame(word, form);
  }

  forgetWordsFrom(word: number): void {
    this.forms.fill(IN_MEMORY, word);
    this.dirty.fill(0, word);
  }

  hold(word: number, form: number, dirty: number): void {
    this.forms[word] = form;
    this.dirty[word] = dirty;
    if (isLowHalf(form)) {
      this.forms[word + 1] = form + 1;
      this.dirty[word + 1] = dirty;
    }
  }

  push(word: number, form: number): void {
    if (form === INT) this.#pushInt(word);
    else if (form === FLOAT) this.#pushFloat(word);
    else if (form === LONG) this.#pushLong(word);
    else this.#pushDouble(word);
  }

  pop(word: number, form: number): void {
    if (isLowHalf(form)) {
      if (isHighHalf(this.forms[word])) this.splitPairOf(word);
      if (isLowHalf(this.forms[word + 1])) this.splitPairOf(word + 1);
    } else this.splitPairOf(word);
    this.popIntoLocal(word, form);
    this.hold(word, form, 1);
  }

  #pushInt(word: number): void {
    const { out, forms } = this;
    if (forms[word] === IN_MEMORY) this.fetch(word, INT);
    const form = forms[word]!;
    const isHigh = isHighHalf(form);
    this.#pushLocal(isHigh ? word - 1 : word, isHigh ? form - 1 : form);
    if (form === INT) return;
    if (form === FLOAT) {
      out.push(Wasm.I32_REINTERPRET_F32);
      return;
    }
    if (form >= DOUBLE) out.push(Wasm.I64_REINTERPRET_F64);
    if (isHigh) out.push(Wasm.I64_CONST, 32, Wasm.I64_SHR_U);
    out.push(Wasm.I32_WRAP_I64);
  }

  #pushFloat(word: number): void {
    if (this.forms[word] === IN_MEMORY) this.fetch(word, FLOAT);
    if (this.forms[word] === FLOAT) this.#pushLocal(word, FLOAT);
    else {
      this.#pushInt(word);
      this.out.push(Wasm.F32_REINTERPRET_I32);
    }
  }

  naturalForm(word: number): number {
    return this.forms[word] === FLOAT ? FLOAT : INT;
  }

  naturalPairForm(word: number): number {
    return this.#isPairOf(word, DOUBLE) ? DOUBLE : LONG;
  }

  #isPairOf(word: number, form: number): boolean {
    return this.forms[word] === form && this.forms[word + 1] === form + 1;
  }

  #fetchPair(word: number, form: number): void {
    if (this.forms[word] === IN_MEMORY && this.forms[word + 1] === IN_MEMORY) this.fetch(word, form);
  }

  #pushLong(word: number): void {
    const { out } = this;
    this.#fetchPair(word, LONG);
    if (this.#isPairOf(word, DOUBLE)) {
      this.#pushLocal(word, DOUBLE);
      out.push(Wasm.I64_REINTERPRET_F64);
      return;
    }
    if (!this.#isPairOf(word, LONG)) {
      this.#pushInt(word);
      out.push(Wasm.I64_EXTEND_I32_U);
      this.#pushInt(word + 1);
      out.push(Wasm.I64_EXTEND_I32_U, Wasm.I64_CONST, 32, Wasm.I64_SHL, Wasm.I64_OR);
      this.pop(word, LONG);
    }
    this.#pushLocal(word, LONG);
  }

  #pushDouble(word: number): void {
    this.#fetchPair(word, DOUBLE);
    if (this.#isPairOf(word, DOUBLE)) this.#pushLocal(word, DOUBLE);
    else {
      this.#pushLong(word);
      this.out.push(Wasm.F64_REINTERPRET_I64);
    }
  }

  splitPairOf(word: number): void {
    const form = this.forms[word];
    const other = isLowHalf(form) ? word + 1 : isHighHalf(form) ? word - 1 : -1;
    if (other < 0) return;
    this.#pushInt(other);
    this.popIntoLocal(other, INT);
    this.forms[other] = INT;
    this.dirty[other]! |= this.dirty[word]!;
  }

  accessValue(opcode: number, number: number): void {
    const value = this.values[number]!;
    if (!this.isRehearsal && !value.local)
      value.local = this.#addLocal(
        value.type === STATIC_PAIR || value.type === FIELD_PAIR ? Wasm.TYPE_I64 : Wasm.TYPE_I32,
      );
    this.out.push(opcode);
    appendUnsigned(this.out, value.local);
  }

  pushNonNull(instruction: Instruction, word: number): void {
    this.leaveIfNull(instruction, word);
    this.push(word, INT);
  }

  leaveIfNull({ address, isChecked }: Instruction, word: number): void {
    if (isChecked) return;
    this.setResumeAddress(address);
    this.#pushInt(word);
    this.out.push(Wasm.I32_EQZ);
    this.leaveIf();
  }
}
