import { DIRECT_ARGUMENTS } from './calling-convention.ts';
import type { CodeWriter } from './code-writer.ts';
import { DISAGREED, IN_MEMORY, INT, isHighHalf, isLowHalf } from './forms.ts';
import { writeInstruction } from './instructions.ts';
import * as Op from './opcodes.ts';
import { established, type Block, type Instruction, type Routine } from './routine.ts';
import { hasWord } from './word-set.ts';

const PATIENT_ROUNDS = 21;

export function agreeOnForms(writer: CodeWriter): void {
  const { blocks, order } = writer.routine;
  const first = order[0]!;
  startRoutine(writer);
  first.formsAtStart = writer.forms;
  first.dirtyAtStart = writer.dirty;
  for (const block of order) block.isStale = block === first;
  writer.isRehearsal = true;
  for (let isChanged = true, round = 0; isChanged; round++) {
    isChanged = false;
    for (const block of order) {
      if (!block.isStale) continue;
      block.isStale = false;
      rehearse(writer, block);
      for (const target of block.targets) {
        const next = blocks.get(target);
        if (next && mergeForms(writer, next, round >= PATIENT_ROUNDS)) {
          next.isStale = true;
          isChanged = true;
        }
      }
    }
  }
  writer.isRehearsal = false;
}

export function startRoutine(writer: CodeWriter): void {
  const { wordCount, isMethodStart, argumentWords } = writer.routine;
  writer.forms = new Uint8Array(wordCount);
  writer.dirty = new Uint8Array(wordCount);
  if (isMethodStart)
    for (let word = 0; word < argumentWords && word < DIRECT_ARGUMENTS; word++) writer.hold(word, INT, 1);
}

export function startBlock(writer: CodeWriter, block: Block): void {
  const forms = established(block.formsAtStart).slice();
  const dirty = established(block.dirtyAtStart).slice();
  for (let word = 0; word < forms.length; word++)
    if (forms[word] === DISAGREED) {
      forms[word] = IN_MEMORY;
      dirty[word] = 0;
    }
  writer.forms = forms;
  writer.dirty = dirty;
}

function rehearse(writer: CodeWriter, block: Block): void {
  startBlock(writer, block);
  for (const instruction of block.code) {
    writer.out.length = 0;
    writeInstruction(writer, instruction);
    pushDecision(writer, instruction);
  }
}

function pushDecision(writer: CodeWriter, { op, a, b }: Instruction): void {
  if ((op >= Op.JEQ && op <= Op.JLEI) || op === Op.TSWITCH || op === Op.LSWITCH) writer.push(a, INT);
  if (op >= Op.JEQ && op <= Op.JLE) writer.push(b, INT);
}

function mergeForms(writer: CodeWriter, block: Block, isImpatient: boolean): boolean {
  const { forms, dirty, routine } = writer;
  const { wordCount } = routine;
  let isChanged = false;
  if (!block.formsAtStart || !block.dirtyAtStart) {
    block.formsAtStart = new Uint8Array(wordCount);
    block.dirtyAtStart = new Uint8Array(wordCount);
    isChanged = true;
  }
  const { formsAtStart, dirtyAtStart } = block;
  const merged = mergedForms(routine, block, formsAtStart, forms, isImpatient);
  for (let word = 0; word < wordCount; word++) {
    const form = merged[word]!;
    if (form !== formsAtStart[word]) {
      formsAtStart[word] = form;
      isChanged = true;
    }
    const isHeld = form !== IN_MEMORY && form !== DISAGREED;
    if (!isHeld) dirtyAtStart[word] = 0;
    else if (dirty[word] && !dirtyAtStart[word]) {
      dirtyAtStart[word] = 1;
      isChanged = true;
    }
  }
  return isChanged;
}

function mergedForms(
  { wordCount }: Routine,
  { live }: Block,
  before: Uint8Array,
  arriving: Uint8Array,
  isImpatient: boolean,
): Uint8Array {
  const merged = before.slice();
  for (let word = 0; word < wordCount; word++)
    if (!hasWord(live, word)) merged[word] = IN_MEMORY;
    else if (arriving[word]! > merged[word]!) merged[word] = isImpatient ? DISAGREED : arriving[word]!;
  for (let word = 0; word < wordCount; word++) {
    const form = merged[word]!;
    if (isLowHalf(form) && merged[word + 1] !== form + 1) {
      merged[word] = hasWord(live, word) ? DISAGREED : IN_MEMORY;
      if (isHighHalf(merged[word + 1])) merged[word + 1] = DISAGREED;
    }
    if (isHighHalf(form) && merged[word - 1] !== form - 1) merged[word] = DISAGREED;
  }
  return merged;
}
