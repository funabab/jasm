import type { Guest } from './guest.ts';
import {
  argumentWordsOf,
  INSTRUCTION_BYTES,
  M_FRAME,
  M_LOCALS,
  M_SHAPE,
  needsLocalsForHandlers,
  OPCODE_MASK,
  resultWordsOf,
} from './guest-layout.ts';
import * as Op from './opcodes.ts';
import { endsBlock } from './operands.ts';
import { NO_VALUE, type Block, type Instruction, type Piece, type Routine } from './routine.ts';
import { emptyWordSet } from './word-set.ts';

const MOST_INSTRUCTIONS = 4000;
const MOST_CASES = 1024;
const nothing: number[] = [];

export function readRoutine(guest: Guest, { address, method, isMethodStart }: Piece): Routine {
  const shape = guest.read(method + M_SHAPE);
  const frameBytes = guest.read(method + M_FRAME);
  const routine: Routine = {
    start: address,
    isMethodStart,
    localWords: guest.read(method + M_LOCALS) >> 2,
    frameBytes,
    wordCount: (frameBytes >> 2) + 2,
    argumentWords: argumentWordsOf(shape),
    resultWords: resultWordsOf(shape),
    needsLocalsForHandlers: needsLocalsForHandlers(shape),
    size: 0,
    blocks: new Map(),
    order: [],
  };
  const instructions = new Map<number, Instruction>();
  const blockStarts = findInstructions(guest, routine, instructions);
  routine.size = instructions.size;
  for (const start of blockStarts)
    if (instructions.has(start)) routine.blocks.set(start, makeBlock(start, instructions, blockStarts));
  return routine;
}

function findInstructions(guest: Guest, routine: Routine, instructions: Map<number, Instruction>): Set<number> {
  const blockStarts = new Set([routine.start]);
  const waiting = [routine.start];
  for (let next = waiting.pop(); next !== undefined; next = waiting.pop()) {
    let address = next;
    while (!instructions.has(address) && instructions.size < MOST_INSTRUCTIONS) {
      const instruction = readInstruction(guest, routine, address);
      instructions.set(address, instruction);
      if (endsBlock(instruction.op)) {
        for (const target of instruction.targets)
          if (!blockStarts.has(target)) {
            blockStarts.add(target);
            waiting.push(target);
          }
        break;
      }
      address += INSTRUCTION_BYTES;
    }
  }
  return blockStarts;
}

function readInstruction(guest: Guest, routine: Routine, address: number): Instruction {
  const { words } = guest;
  const first = words[address >> 2]!;
  const immediate = words[(address >> 2) + 1]!;
  const op = first & OPCODE_MASK;
  const instruction: Instruction = {
    address,
    op,
    a: first >>> 16,
    b: immediate & 0xffff,
    c: immediate >>> 16,
    immediate,
    targets: nothing,
    caseKeys: nothing,
    argumentWords: 0,
    resultWords: 0,
    value: NO_VALUE,
    isValueHeld: false,
    isChecked: false,
  };
  if (op >= Op.JEQ && op <= Op.JLEI) {
    const following = address + INSTRUCTION_BYTES;
    instruction.targets = [following + (immediate >> 16) * INSTRUCTION_BYTES, following];
  } else if (op === Op.JMP || op === Op.JSUB) instruction.targets = [immediate];
  else if (op === Op.JBACK) instruction.targets = [guest.skipHotMark(immediate)];
  else if (op === Op.TSWITCH) readTableSwitch(words, immediate >> 2, instruction);
  else if (op === Op.LSWITCH) readLookupSwitch(words, immediate >> 2, instruction);
  else if (op >= Op.CALL && op <= Op.CALLI) {
    const shape =
      op === Op.CALLV
        ? instruction.c
        : op === Op.CALLI
          ? guest.shapeOfInterfaceMethod(immediate)
          : guest.read(immediate + M_SHAPE);
    instruction.argumentWords = argumentWordsOf(shape);
    instruction.resultWords = resultWordsOf(shape);
  } else if (op === Op.NATIVE) instruction.argumentWords = routine.argumentWords;
  else if (op === Op.RET) instruction.resultWords = routine.resultWords;
  return instruction;
}

function readTableSwitch(words: Uint32Array, table: number, instruction: Instruction): void {
  const count = words[table + 1]!;
  const otherwise = words[table + 2]!;
  if (count <= MOST_CASES) instruction.targets = [...words.subarray(table + 3, table + 3 + count), otherwise];
}

function readLookupSwitch(words: Uint32Array, table: number, instruction: Instruction): void {
  const count = words[table]!;
  const otherwise = words[table + 1]!;
  if (count > MOST_CASES) return;
  instruction.caseKeys = [];
  instruction.targets = [];
  for (let i = 0; i < count; i++) {
    instruction.caseKeys.push(words[table + 2 + i * 2]! | 0);
    instruction.targets.push(words[table + 3 + i * 2]!);
  }
  instruction.targets.push(otherwise);
}

function makeBlock(start: number, instructions: Map<number, Instruction>, blockStarts: Set<number>): Block {
  const code: Instruction[] = [];
  let targets = nothing;
  for (let address = start; ; address += INSTRUCTION_BYTES) {
    const instruction = instructions.get(address);
    if (!instruction || (address !== start && blockStarts.has(address))) {
      targets = [address];
      break;
    }
    code.push(instruction);
    if (endsBlock(instruction.op)) {
      targets = instruction.targets;
      break;
    }
  }
  const unknown = emptyWordSet(0);
  return {
    address: start,
    code,
    targets,
    position: -1,
    dominator: null,
    dominated: [],
    predecessors: [],
    forwardEntries: 0,
    isLoopHead: false,
    reads: unknown,
    writes: unknown,
    live: unknown,
    enclosingLoops: [],
    loop: null,
    isStale: false,
    knownAtStart: null,
    heldAtEnd: null,
    formsAtStart: null,
    dirtyAtStart: null,
  };
}
