import { writeArithmetic } from './arithmetic.ts';
import { LOCAL_FRAME_POINTER } from './calling-convention.ts';
import { writeCall, writeNativeMethod } from './calls.ts';
import type { CodeWriter } from './code-writer.ts';
import { INT, LONG } from './forms.ts';
import { INSTRUCTION_BYTES } from './guest-layout.ts';
import { writeMemoryAccess } from './memory-access.ts';
import {
  writeCast,
  writeClassInitialization,
  writeEnterMonitor,
  writeInstanceOf,
  writeLeaveMonitor,
  writeNewArray,
  writeNewObject,
} from './objects.ts';
import * as Op from './opcodes.ts';
import type { Instruction } from './routine.ts';
import { LOCAL_GET } from './wasm-opcodes.ts';

export function writeInstruction(writer: CodeWriter, instruction: Instruction): void {
  const { op, address, a, b, immediate } = instruction;
  if (op >= Op.ADD && op <= Op.DCMPG) {
    writeArithmetic(writer, instruction);
    return;
  }
  if (op >= Op.LD8 && op <= Op.PUTS2) {
    writeMemoryAccess(writer, instruction);
    return;
  }
  switch (op) {
    case Op.MOV:
      copy(writer, a, b, writer.naturalForm(b));
      break;
    case Op.MOV2:
      copy(writer, a, b, writer.naturalPairForm(b));
      break;
    case Op.CONST:
      writer.constant(immediate);
      writer.pop(a, INT);
      break;
    case Op.JSUB:
      writer.constant(address + INSTRUCTION_BYTES);
      writer.pop(a, INT);
      break;
    case Op.CALL:
    case Op.CALLN:
    case Op.CALLV:
    case Op.CALLI:
      writeCall(writer, instruction);
      break;
    case Op.NATIVE:
      writeNativeMethod(writer, instruction);
      break;
    case Op.RET1:
      storeResultInFrame(writer, a, INT);
      break;
    case Op.RET2:
      storeResultInFrame(writer, a, LONG);
      break;
    case Op.NEW:
      writeNewObject(writer, instruction);
      break;
    case Op.NEWA:
      writeNewArray(writer, instruction);
      break;
    case Op.CAST:
      writeCast(writer, instruction);
      break;
    case Op.INST:
      writeInstanceOf(writer, instruction);
      break;
    case Op.ENTER:
      writeEnterMonitor(writer, instruction);
      break;
    case Op.LEAVE:
      writeLeaveMonitor(writer, instruction);
      break;
    case Op.INIT:
      writeClassInitialization(writer, instruction);
      break;
  }
}

function copy(writer: CodeWriter, to: number, from: number, form: number): void {
  writer.push(from, form);
  writer.pop(to, form);
}

function storeResultInFrame(writer: CodeWriter, word: number, form: number): void {
  if (writer.routine.isMethodStart) return;
  writer.out.push(LOCAL_GET, LOCAL_FRAME_POINTER);
  writer.push(word, form);
  writer.storeInFrame(0, form);
}
