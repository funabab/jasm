import type { Abi } from '../abi.ts';
import { DIRECT_ARGUMENTS } from './calling-convention.ts';
import { CodeWriter } from './code-writer.ts';
import { orderBlocks } from './control-flow.ts';
import { writeFunctionBody } from './function-body.ts';
import { Guest } from './guest.ts';
import {
  argumentWordsOf,
  M_HOT,
  M_LOCALS,
  M_SHAPE,
  R_A,
  R_B,
  R_DEEP,
  R_FP,
  R_LEFT,
  R_LIMIT,
  R_PC,
  resultWordsOf,
} from './guest-layout.ts';
import { KnownValues } from './known-values.ts';
import { findLiveWords } from './liveness.ts';
import { encodeModule, importsFor, wrapAsMethod, type FunctionCode } from './module-writer.ts';
import { readRoutine } from './register-code.ts';
import type { Piece } from './routine.ts';
import { IMPORTED_FUNCTIONS } from './calling-convention.ts';
import { agreeOnForms } from './word-forms.ts';

const MOST_FUNCTIONS_IN_MODULE = 12;
const FULL_MODULE_INSTRUCTIONS = 3000;
const LONGEST_AT_A_TIME_MS = 4;
const SHORTEST_WORTH_ENTERING = 25;
const STACK_FOR_TRANSLATED_CALLS = 0x4000;
const RESULT_TYPES = 3;
const TRANSLATE_FREQUENT = 1;
const TRANSLATE_EVERYTHING = 2;

type Run = (frame: number, budget: number) => number;
const isRun = (value: unknown): value is Run => typeof value === 'function';

interface Translation {
  run: Run;
  localBytes: number;
  tableIndex: number;
  isWorthEntering: boolean;
  isHooked: boolean;
}

export class Translator {
  translated = 0;
  refused = 0;
  moduleBytes = 0;
  milliseconds = 0;
  lastError: unknown = null;
  readonly #guest: Guest;
  readonly #longestAtATimeMs: number;
  #msSinceBreak = 0;
  readonly #table = new WebAssembly.Table({ initial: 256, element: 'anyfunc' });
  readonly #imports: WebAssembly.Imports;
  #nextTableIndex = RESULT_TYPES;
  readonly #loops = new Map<number, Translation | null>();
  readonly #methods = new Map<number, Translation | null>();

  constructor(core: Abi, machine: bigint, isEverythingTranslated = false) {
    this.#guest = new Guest(core, machine);
    this.#longestAtATimeMs = isEverythingTranslated ? Infinity : LONGEST_AT_A_TIME_MS;
    this.#imports = importsFor(core, this.#table);
    for (let resultWords = 0; resultWords < RESULT_TYPES; resultWords++)
      this.#table.set(resultWords, wrapAsMethod(resultWords, this.#untranslatedMethod(resultWords)));
    this.#guest.enableTranslation(isEverythingTranslated ? TRANSLATE_EVERYTHING : TRANSLATE_FREQUENT);
  }

  #untranslatedMethod(resultWords: number) {
    const guest = this.#guest;
    const answer = (budget: number, low: number, high: number) => {
      if (!resultWords) return budget;
      return [budget, resultWords === 1 ? low | 0 : BigInt.asIntN(64, BigInt(low) | (BigInt(high) << 32n))];
    };
    return (frame: number, budget: number, ...args: number[]) => {
      guest.refresh();
      const method = guest.read(R_A);
      const translation = this.#translateMethod(method, false);
      const argumentWords = Math.min(argumentWordsOf(guest.read(method + M_SHAPE)), DIRECT_ARGUMENTS);
      for (let i = 0; i < argumentWords; i++) guest.write(frame + i * 4, args[i]!);
      if (!translation) {
        guest.write(R_PC, guest.codeOf(method));
        guest.write(R_FP, frame);
        guest.write(R_LEFT, budget);
        return answer(0, 0, 0);
      }
      const budgetLeft = translation.run(frame, budget);
      guest.refresh();
      return budgetLeft ? answer(budgetLeft, guest.read(frame), guest.read(frame + 4)) : answer(0, 0, 0);
    };
  }

  noteBreak(): void {
    this.#msSinceBreak = 0;
  }

  runHotCode(): number {
    const guest = this.#guest;
    guest.refresh();
    const translation = this.#findHotCode(guest.read(R_A), guest.read(R_B));
    if (translation) {
      const frame = guest.read(R_FP);
      guest.write(R_DEEP, Math.min(guest.read(R_LIMIT), frame + STACK_FOR_TRANSLATED_CALLS));
      const returnAddress = guest.read(frame + translation.localBytes);
      const callerFrame = guest.read(frame + translation.localBytes + 4);
      const budgetLeft = translation.run(frame, guest.read(R_LEFT));
      guest.refresh();
      if (budgetLeft) {
        guest.write(R_PC, returnAddress);
        guest.write(R_FP, callerFrame);
        guest.write(R_LEFT, budgetLeft);
      }
    }
    return guest.core.jm_go(guest.machine);
  }

  #findHotCode(address: number, methodOrKind: number): Translation | null {
    if (methodOrKind > 1) {
      this.#translateMethod(methodOrKind, true);
      return null;
    }
    if (methodOrKind) return this.#methods.get(address) ?? this.#translateMethod(this.#guest.methodAt(address), true);
    const loop = this.#loops.get(address);
    return loop === undefined ? this.#translateLoop(address) : loop;
  }

  #translateMethod(method: number, isHookWanted: boolean): Translation | null {
    const guest = this.#guest;
    const address = guest.codeOf(method);
    if (!address) return null;
    if (!this.#methods.has(address)) this.#translate({ address, method, isMethodStart: true });
    const translation = this.#methods.get(address) ?? null;
    if (translation && !guest.read(method + M_HOT)) guest.write(method + M_HOT, translation.tableIndex);
    if (isHookWanted && translation?.isWorthEntering && !translation.isHooked) {
      translation.isHooked = true;
      guest.core.jm_hook(guest.machine, address, method);
      guest.refresh();
    }
    return translation;
  }

  #translateLoop(address: number): Translation | null {
    const guest = this.#guest;
    const method = guest.methodAt(address);
    if (method) this.#translate({ address, method, isMethodStart: false });
    else this.#loops.set(address, null);
    const translation = this.#loops.get(address) ?? null;
    if (translation) {
      guest.core.jm_hook(guest.machine, address, 0);
      guest.refresh();
    }
    return translation;
  }

  #translate(piece: Piece): void {
    if (this.#msSinceBreak >= this.#longestAtATimeMs) return;
    const pieces = [piece];
    try {
      this.#translateTogether(pieces);
    } catch (error) {
      this.refused++;
      this.lastError = error;
      for (const { address, isMethodStart } of pieces) (isMethodStart ? this.#methods : this.#loops).set(address, null);
    }
  }

  #translateTogether(pieces: Piece[]): void {
    const guest = this.#guest;
    const started = performance.now();
    const functions: FunctionCode[] = [];
    const isWorthEntering: boolean[] = [];
    let instructions = 0;

    const functionOf = (method: number) => {
      let index = pieces.findIndex((piece) => piece.method === method && piece.isMethodStart);
      const hasTime = this.#msSinceBreak + performance.now() - started < this.#longestAtATimeMs;
      const hasRoom = hasTime && pieces.length < MOST_FUNCTIONS_IN_MODULE && instructions < FULL_MODULE_INSTRUCTIONS;
      if (index < 0 && hasRoom && !guest.read(method + M_HOT)) {
        const address = guest.codeOf(method);
        if (address && !this.#methods.has(address)) index = pieces.push({ address, method, isMethodStart: true }) - 1;
      }
      return index < 0 ? -1 : index + IMPORTED_FUNCTIONS;
    };
    for (const piece of pieces) {
      const { body, size, hasCalls } = translatePiece(guest, piece, functionOf);
      const shape = guest.read(piece.method + M_SHAPE);
      instructions += size;
      isWorthEntering.push(size >= SHORTEST_WORTH_ENTERING || hasCalls);
      functions.push({
        body,
        isMethod: piece.isMethodStart,
        argumentWords: argumentWordsOf(shape),
        resultWords: piece.isMethodStart ? resultWordsOf(shape) : 0,
      });
    }

    const bytes = encodeModule(functions, guest.base);
    const { exports } = new WebAssembly.Instance(new WebAssembly.Module(bytes), this.#imports);
    let nextEntrance = pieces.length;
    pieces.forEach(({ address, method, isMethodStart }, i) => {
      const run = exports[isMethodStart ? nextEntrance++ : i];
      if (!isRun(run)) throw new Error('no function came out');
      const translation: Translation = {
        run,
        localBytes: guest.read(method + M_LOCALS),
        tableIndex: 0,
        isWorthEntering: isWorthEntering[i]!,
        isHooked: false,
      };
      if (isMethodStart) {
        translation.tableIndex = this.#addToTable(exports[i]);
        guest.write(method + M_HOT, translation.tableIndex);
        this.#methods.set(address, translation);
      } else this.#loops.set(address, translation);
    });
    this.translated += pieces.length;
    this.moduleBytes += bytes.length;
    const spentMs = performance.now() - started;
    this.milliseconds += spentMs;
    this.#msSinceBreak += spentMs;
  }

  #addToTable(method: WebAssembly.ExportValue | undefined): number {
    const index = this.#nextTableIndex++;
    if (index >= this.#table.length) this.#table.grow(this.#table.length);
    this.#table.set(index, method);
    return index;
  }
}

function translatePiece(guest: Guest, piece: Piece, functionOf: (method: number) => number) {
  const routine = readRoutine(guest, piece);
  orderBlocks(routine);
  findLiveWords(routine);
  const known = new KnownValues(routine);
  known.find();
  const writer = new CodeWriter(guest, routine, known.values, functionOf);
  agreeOnForms(writer);
  const body = writeFunctionBody(writer);
  return { body, size: routine.size, hasCalls: writer.hasCalls };
}
