import { LOCAL_FRAME_POINTER, LOCAL_RESUME_AT, LOCAL_TEMP_3, PARAM_BUDGET, PARAM_FRAME } from './calling-convention.ts';
import type { CodeWriter } from './code-writer.ts';
import { DISAGREED, FLOAT, IN_MEMORY, INT, isLowHalf, LONG } from './forms.ts';
import { BACK_TO_LOOP_HEAD, directionOf, FORWARD, INTO_LOOP_MIDDLE } from './control-flow.ts';
import { ARRAY_LENGTH, R_DEEP, R_FP, R_LEFT, R_PC } from './guest-layout.ts';
import { writeInstruction } from './instructions.ts';
import { FIELD, FIELD_PAIR, FRAME_WORD, LENGTH, STATIC_PAIR } from './known-values.ts';
import { everyWord, liveAfter, stepBack } from './liveness.ts';
import * as Op from './opcodes.ts';
import { canLeave, endsBlock } from './operands.ts';
import { established, type Block, type Instruction } from './routine.ts';
import * as Wasm from './wasm-opcodes.ts';
import { appendAll, appendUnsigned } from './wasm-encoding.ts';
import { startBlock, startRoutine } from './word-forms.ts';
import { hasWord, type WordSet } from './word-set.ts';

const COMPARISONS = [Wasm.I32_EQ, Wasm.I32_NE, Wasm.I32_LT_S, Wasm.I32_GE_S, Wasm.I32_GT_S, Wasm.I32_LE_S];
const CASES_TESTED_IN_TURN = 3;

export function writeFunctionBody(writer: CodeWriter): number[] {
  const code: number[] = [];
  writer.out = code;
  startRoutine(writer);
  writeStart(writer);
  const first = writer.routine.order[0]!;
  bringIntoFormsOf(writer, first);
  readAheadOf(writer, first, null);
  writeWithDominated(writer, first);
  code.push(Wasm.UNREACHABLE);

  const exits = writeExits(writer);
  const body: number[] = [];
  appendUnsigned(body, writer.localTypes.length);
  for (const type of writer.localTypes) body.push(1, type);
  for (let i = 0; i <= writer.exits.size; i++) body.push(Wasm.BLOCK, Wasm.NO_RESULT);
  appendAll(body, code);
  appendAll(body, exits);
  return body;
}

function writeStart(writer: CodeWriter): void {
  const { out, guest, routine } = writer;
  out.push(Wasm.LOCAL_GET, PARAM_FRAME);
  writer.constant(guest.base);
  out.push(Wasm.I32_ADD, Wasm.LOCAL_SET, LOCAL_FRAME_POINTER);
  if (!routine.isMethodStart) return;
  writer.setResumeAddress(routine.start);
  out.push(Wasm.LOCAL_GET, PARAM_FRAME);
  writer.constant(routine.frameBytes);
  out.push(Wasm.I32_ADD);
  writer.loadFrom(R_DEEP);
  out.push(Wasm.I32_GT_U, Wasm.BR_IF);
  appendUnsigned(out, writer.exitDepth(writer.unsavedWords(everyWord(routine))));
}

function writeExits(writer: CodeWriter): number[] {
  const out: number[] = [];
  writer.out = out;
  let following = writer.exits.size;
  for (const { unsaved, isAfterCallee } of writer.exits.values()) {
    out.push(Wasm.END);
    for (const [word, form] of unsaved) writer.save(word, form);
    following--;
    if (isAfterCallee) {
      writer.pushEmptyAnswer();
      out.push(Wasm.RETURN);
    } else {
      out.push(Wasm.BR);
      appendUnsigned(out, following);
    }
  }
  out.push(Wasm.END);
  writer.storeLocalAt(R_PC, LOCAL_RESUME_AT);
  writer.storeLocalAt(R_FP, PARAM_FRAME);
  writer.storeLocalAt(R_LEFT, PARAM_BUDGET);
  writer.pushEmptyAnswer();
  out.push(Wasm.END);
  return out;
}

function writeWithDominated(writer: CodeWriter, block: Block): void {
  const followers = block.dominated
    .filter((dominated) => dominated.forwardEntries > 1)
    .sort((x, y) => x.position - y.position);
  if (block.isLoopHead) writer.open(Wasm.LOOP, block);
  writeBeforeFollowers(writer, block, followers);
  if (block.isLoopHead) writer.close();
}

function writeBeforeFollowers(writer: CodeWriter, block: Block, followers: Block[]): void {
  const last = followers.pop();
  if (!last) {
    writeBlock(writer, block);
    return;
  }
  writer.open(Wasm.BLOCK, last);
  writeBeforeFollowers(writer, block, followers);
  writer.close();
  writeWithDominated(writer, last);
}

function writeBlock(writer: CodeWriter, block: Block): void {
  const { routine } = writer;
  const { code, targets } = block;
  startBlock(writer, block);
  const live = liveAfter(routine, block);
  const liveBefore: WordSet[] = [];
  for (let i = code.length - 1; i >= 0; i--) {
    stepBack(routine, code[i]!, live);
    if (canLeave(code[i]!.op)) liveBefore[i] = live.slice();
  }
  code.forEach((instruction, i) => {
    writer.liveOnLeaving = liveBefore[i];
    writeInstruction(writer, instruction);
  });

  const last = code.at(-1)!;
  const { op } = last;
  if (!endsBlock(op) || op === Op.JMP || op === Op.JSUB) goTo(writer, block, targets[0]!);
  else if (op === Op.JBACK) goBack(writer, block, targets[0]!);
  else if (op >= Op.JEQ && op <= Op.JLEI) writeBranch(writer, block, last);
  else if (op >= Op.RET && op <= Op.RET2) writeReturn(writer, last);
  else if (targets.length) writeSwitch(writer, block, last);
  else writer.leave(last.address, liveBefore[code.length - 1] ?? everyWord(routine));
}

function goTo(writer: CodeWriter, block: Block, target: number): void {
  const next = writer.routine.blocks.get(target);
  const direction = next ? directionOf(block, next) : INTO_LOOP_MIDDLE;
  if (!next || direction === INTO_LOOP_MIDDLE) {
    writer.leave(target, next?.live ?? everyWord(writer.routine));
    return;
  }
  const { forms, dirty } = writer;
  writer.forms = forms.slice();
  writer.dirty = dirty.slice();
  bringIntoFormsOf(writer, next);
  if (direction === FORWARD) readAheadOf(writer, next, block.heldAtEnd);
  if (direction === BACK_TO_LOOP_HEAD || next.forwardEntries > 1) {
    writer.out.push(Wasm.BR);
    appendUnsigned(writer.out, writer.depthOf(next));
  } else writeWithDominated(writer, next);
  writer.forms = forms;
  writer.dirty = dirty;
}

function goBack(writer: CodeWriter, block: Block, target: number): void {
  writer.setResumeAddress(target);
  writer.out.push(
    Wasm.LOCAL_GET,
    PARAM_BUDGET,
    Wasm.I32_CONST,
    1,
    Wasm.I32_SUB,
    Wasm.LOCAL_TEE,
    PARAM_BUDGET,
    Wasm.I32_EQZ,
  );
  writer.liveOnLeaving = writer.routine.blocks.get(target)?.live ?? everyWord(writer.routine);
  writer.leaveIf();
  goTo(writer, block, target);
}

function writeBranch(writer: CodeWriter, block: Block, { op, a, b, immediate, targets }: Instruction): void {
  const [taken = 0, following = 0] = targets;
  if (taken === following) {
    goTo(writer, block, taken);
    return;
  }
  writer.push(a, INT);
  if (op >= Op.JEQI) writer.constant((immediate << 16) >> 16);
  else writer.push(b, INT);
  writer.out.push(COMPARISONS[(op - Op.JEQ) % COMPARISONS.length]!);
  writer.open(Wasm.IF);
  goTo(writer, block, taken);
  writer.close();
  goTo(writer, block, following);
}

function writeReturn(writer: CodeWriter, { op, a }: Instruction): void {
  const { isMethodStart, resultWords } = writer.routine;
  writer.out.push(Wasm.LOCAL_GET, PARAM_BUDGET);
  if (isMethodStart && resultWords === 1) writer.push(op === Op.RET1 ? a : 0, INT);
  if (isMethodStart && resultWords === 2) writer.push(op === Op.RET2 ? a : 0, LONG);
  writer.out.push(Wasm.RETURN);
}

function writeSwitch(writer: CodeWriter, block: Block, instruction: Instruction): void {
  const { op, address, a, targets } = instruction;
  const destinations = [...new Set(targets)];
  const labelOf = (destination: number) => address * 4096 + destination;
  const pushDepth = (target: number) =>
    appendUnsigned(writer.out, writer.depthOf(labelOf(destinations.indexOf(target))));
  for (let i = destinations.length - 1; i >= 0; i--) writer.open(Wasm.BLOCK, labelOf(i));
  writer.push(a, INT);
  if (op === Op.TSWITCH) writeTableJump(writer, instruction, pushDepth);
  else {
    writer.out.push(Wasm.LOCAL_SET, LOCAL_TEMP_3);
    writeCaseSearch(writer, instruction, pushDepth, 0, targets.length - 1);
  }
  for (const destination of destinations) {
    writer.close();
    goTo(writer, block, destination);
  }
}

type PushDepth = (target: number) => void;

function writeTableJump(writer: CodeWriter, { immediate: table, targets }: Instruction, pushDepth: PushDepth): void {
  writer.constant(writer.guest.read(table));
  writer.out.push(Wasm.I32_SUB, Wasm.BR_TABLE);
  appendUnsigned(writer.out, targets.length - 1);
  targets.forEach(pushDepth);
}

function writeCaseSearch(
  writer: CodeWriter,
  instruction: Instruction,
  pushDepth: PushDepth,
  from: number,
  to: number,
): void {
  const { out } = writer;
  const { caseKeys, targets } = instruction;
  if (to - from <= CASES_TESTED_IN_TURN) {
    for (let i = from; i < to; i++) {
      out.push(Wasm.LOCAL_GET, LOCAL_TEMP_3);
      writer.constant(caseKeys[i]!);
      out.push(Wasm.I32_EQ, Wasm.BR_IF);
      pushDepth(targets[i]!);
    }
    out.push(Wasm.BR);
    pushDepth(targets.at(-1)!);
    return;
  }
  const middle = (from + to) >> 1;
  out.push(Wasm.LOCAL_GET, LOCAL_TEMP_3);
  writer.constant(caseKeys[middle]!);
  out.push(Wasm.I32_LT_S);
  writer.open(Wasm.IF);
  writeCaseSearch(writer, instruction, pushDepth, from, middle);
  writer.close();
  writeCaseSearch(writer, instruction, pushDepth, middle, to);
}

function bringIntoFormsOf(writer: CodeWriter, block: Block): void {
  const formsAtStart = established(block.formsAtStart);
  const { forms, dirty, routine } = writer;
  for (let word = 0; word < routine.wordCount; word++) {
    const wanted = formsAtStart[word]!;
    if (!hasWord(block.live, word) || wanted === forms[word]) continue;
    if (wanted === IN_MEMORY || wanted === DISAGREED) {
      if (dirty[word]) writer.save(word, forms[word]!);
      dirty[word] = 0;
    } else if (wanted === INT || wanted === FLOAT || isLowHalf(wanted)) {
      const wasDirty = isLowHalf(wanted) ? dirty[word]! | dirty[word + 1]! : dirty[word]!;
      writer.push(word, wanted);
      writer.pop(word, wanted);
      writer.hold(word, wanted, wasDirty);
    }
  }
}

function readAheadOf(writer: CodeWriter, block: Block, held: Set<number> | null): void {
  if (!block.loop) return;
  for (const value of block.loop.readAhead) if (!held?.has(value)) readAhead(writer, value);
}

function readAhead(writer: CodeWriter, number: number): void {
  const { out, values } = writer;
  const { type, base, offset } = values[number]!;
  const form = type === STATIC_PAIR || type === FIELD_PAIR ? LONG : INT;
  const pushObject = () => {
    if (values[base]!.type === FRAME_WORD) writer.push(base, INT);
    else writer.accessValue(Wasm.LOCAL_GET, base);
  };
  if (type < FIELD) {
    out.push(Wasm.I32_CONST, 0);
    writer.load(form, offset);
  } else if (type === LENGTH) {
    pushObject();
    writer.load(form, ARRAY_LENGTH);
  } else {
    pushObject();
    writer.load(form, offset);
    out.push(form === LONG ? Wasm.I64_CONST : Wasm.I32_CONST, 0);
    pushObject();
    out.push(Wasm.SELECT);
  }
  writer.accessValue(Wasm.LOCAL_SET, number);
}
