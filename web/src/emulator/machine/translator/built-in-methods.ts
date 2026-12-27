import { LOCAL_TEMP_1, LOCAL_TEMP_2, LOCAL_TEMP_3, PARAM_BUDGET } from './calling-convention.ts';
import type { CodeWriter } from './code-writer.ts';
import { IN_MEMORY, INT } from './forms.ts';
import {
  ARRAY_ELEMENTS,
  ARRAY_LENGTH,
  BOXED_VALUE,
  BUFFER_ARRAY,
  BUFFER_COUNT,
  C_SHIFT,
  GRAPHICS_COLOR,
  OBJECT_CLASS,
  STRING_LENGTH,
} from './guest-layout.ts';
import * as Wasm from './wasm-opcodes.ts';

const LENGTH_OF_STRING = 1;
const CHAR_OF_STRING = 2;
const COUNT_OF_BUFFER = 3;
const CHAR_OF_BUFFER = 4;
const APPEND_CHAR = 5;
const ELEMENT_OF_VECTOR = 6;
const IS_VECTOR_EMPTY = 7;
const COPY_ARRAY = 8;
const ABSOLUTE = 9;
const MAXIMUM = 10;
const MINIMUM = 11;
const SET_COLOR = 12;
const UNBOX = 13;
const READ_FIELD = 1;

const LONGEST_ELEMENT_SHIFT = 3;
const OPAQUE = 0xff000000;

export function openBuiltInMethod(
  writer: CodeWriter,
  kind: number,
  firstWord: number,
  argumentWords: number,
  isCall: boolean,
): void {
  const { out } = writer;
  const budgetLeft = LOCAL_TEMP_2;
  for (let word = firstWord; word < firstWord + argumentWords; word++)
    if (writer.forms[word] === IN_MEMORY) writer.fetch(word, INT);
  writer.open(Wasm.BLOCK);
  out.push(Wasm.BLOCK, Wasm.NO_RESULT);
  if (isCall) {
    out.push(Wasm.LOCAL_GET, PARAM_BUDGET, Wasm.I32_CONST, 1, Wasm.I32_SUB, Wasm.LOCAL_TEE, budgetLeft, Wasm.I32_EQZ);
    giveUpIf(writer);
  }
  writeBody(writer, kind, firstWord);
  if (isCall) out.push(Wasm.LOCAL_GET, budgetLeft, Wasm.LOCAL_SET, PARAM_BUDGET);
  out.push(Wasm.BR, 1, Wasm.END);
}

function giveUpIf(writer: CodeWriter): void {
  writer.out.push(Wasm.BR_IF, 0);
}

function writeBody(writer: CodeWriter, kind: number, firstWord: number): void {
  const { out } = writer;
  const push = (argument: number) => writer.push(firstWord + argument, INT);
  const answer = () => writer.popIntoLocal(firstWord, INT);
  switch (kind) {
    case LENGTH_OF_STRING:
      push(0);
      writer.load(INT, STRING_LENGTH);
      answer();
      return;
    case CHAR_OF_STRING:
      pushItemAddress(writer, push, STRING_LENGTH, 1, false);
      loadChar(writer);
      answer();
      return;
    case COUNT_OF_BUFFER:
      push(0);
      writer.load(INT, BUFFER_COUNT);
      answer();
      return;
    case CHAR_OF_BUFFER:
      pushItemAddress(writer, push, BUFFER_COUNT, 1, true);
      loadChar(writer);
      answer();
      return;
    case APPEND_CHAR:
      writeAppendChar(writer, push);
      return;
    case ELEMENT_OF_VECTOR:
      pushItemAddress(writer, push, BUFFER_COUNT, 2, true);
      writer.load(INT, ARRAY_ELEMENTS);
      answer();
      return;
    case IS_VECTOR_EMPTY:
      push(0);
      writer.load(INT, BUFFER_COUNT);
      out.push(Wasm.I32_EQZ);
      answer();
      return;
    case COPY_ARRAY:
      writeArrayCopy(writer, push);
      return;
    case ABSOLUTE:
      out.push(Wasm.I32_CONST, 0);
      push(0);
      out.push(Wasm.I32_SUB);
      push(0);
      push(0);
      out.push(Wasm.I32_CONST, 0, Wasm.I32_LT_S, Wasm.SELECT);
      answer();
      return;
    case MAXIMUM:
    case MINIMUM:
      push(0);
      push(1);
      push(0);
      push(1);
      out.push(kind === MAXIMUM ? Wasm.I32_GT_S : Wasm.I32_LT_S, Wasm.SELECT);
      answer();
      return;
    case SET_COLOR:
      push(0);
      push(1);
      writer.constant(OPAQUE);
      out.push(Wasm.I32_OR);
      writer.store(INT, GRAPHICS_COLOR);
      return;
    case UNBOX:
      push(0);
      writer.load(INT, BOXED_VALUE);
      answer();
      return;
  }
  const field = kind & 0xffff;
  push(0);
  if (kind >> 16 === READ_FIELD) {
    writer.load(INT, field);
    answer();
  } else {
    push(1);
    writer.store(INT, field);
  }
}

type PushArgument = (argument: number) => void;

function pushItemAddress(
  writer: CodeWriter,
  push: PushArgument,
  countOffset: number,
  shift: number,
  isInBuffer: boolean,
): void {
  const { out } = writer;
  push(1);
  push(0);
  writer.load(INT, countOffset);
  out.push(Wasm.I32_GE_U);
  giveUpIf(writer);
  push(0);
  if (isInBuffer) writer.load(INT, BUFFER_ARRAY);
  push(1);
  out.push(Wasm.I32_CONST, shift, Wasm.I32_SHL, Wasm.I32_ADD);
}

function loadChar(writer: CodeWriter): void {
  writer.out.push(Wasm.I32_LOAD16_U);
  writer.guestOffset(ARRAY_ELEMENTS, 1);
}

function writeAppendChar(writer: CodeWriter, push: PushArgument): void {
  const { out } = writer;
  const count = LOCAL_TEMP_1;
  const chars = LOCAL_TEMP_3;
  push(0);
  writer.load(INT, BUFFER_COUNT);
  out.push(Wasm.LOCAL_SET, count);
  push(0);
  writer.load(INT, BUFFER_ARRAY);
  out.push(Wasm.LOCAL_TEE, chars, Wasm.I32_EQZ);
  giveUpIf(writer);
  out.push(Wasm.LOCAL_GET, count, Wasm.LOCAL_GET, chars);
  writer.load(INT, ARRAY_LENGTH);
  out.push(Wasm.I32_GE_U);
  giveUpIf(writer);
  out.push(Wasm.LOCAL_GET, chars, Wasm.LOCAL_GET, count, Wasm.I32_CONST, 1, Wasm.I32_SHL, Wasm.I32_ADD);
  push(1);
  out.push(Wasm.I32_STORE16);
  writer.guestOffset(ARRAY_ELEMENTS, 1);
  push(0);
  out.push(Wasm.LOCAL_GET, count, Wasm.I32_CONST, 1, Wasm.I32_ADD);
  writer.store(INT, BUFFER_COUNT);
}

function writeArrayCopy(writer: CodeWriter, push: PushArgument): void {
  const { out } = writer;
  const [source, sourceStart, target, targetStart, count] = [0, 1, 2, 3, 4];
  const shift = LOCAL_TEMP_1;
  const giveUpIfNull = (array: number) => {
    push(array);
    out.push(Wasm.I32_EQZ);
    giveUpIf(writer);
  };
  const giveUpIfBeyondEnd = (array: number, start: number) => {
    push(start);
    push(count);
    out.push(Wasm.I32_ADD);
    push(array);
    writer.load(INT, ARRAY_LENGTH);
    out.push(Wasm.I32_GT_U);
    giveUpIf(writer);
  };
  const pushAddress = (array: number, start: number) => {
    push(array);
    push(start);
    out.push(Wasm.LOCAL_GET, shift, Wasm.I32_SHL, Wasm.I32_ADD);
    writer.constant(writer.guest.base + ARRAY_ELEMENTS);
    out.push(Wasm.I32_ADD);
  };
  giveUpIfNull(source);
  giveUpIfNull(target);
  push(source);
  writer.load(INT, OBJECT_CLASS);
  out.push(Wasm.LOCAL_TEE, shift);
  push(target);
  writer.load(INT, OBJECT_CLASS);
  out.push(Wasm.I32_NE);
  giveUpIf(writer);
  out.push(Wasm.LOCAL_GET, shift);
  writer.load(INT, C_SHIFT);
  out.push(Wasm.LOCAL_TEE, shift, Wasm.I32_CONST, LONGEST_ELEMENT_SHIFT, Wasm.I32_GT_U);
  giveUpIf(writer);
  push(sourceStart);
  push(targetStart);
  out.push(Wasm.I32_OR);
  push(count);
  out.push(Wasm.I32_OR, Wasm.I32_CONST, 0, Wasm.I32_LT_S);
  giveUpIf(writer);
  giveUpIfBeyondEnd(source, sourceStart);
  giveUpIfBeyondEnd(target, targetStart);
  pushAddress(target, targetStart);
  pushAddress(source, sourceStart);
  push(count);
  out.push(Wasm.LOCAL_GET, shift, Wasm.I32_SHL, Wasm.EXTENDED, Wasm.MEMORY_COPY, 0, 0);
}
