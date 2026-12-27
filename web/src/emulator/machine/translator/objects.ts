import { ABOUT_IS_INSTANCE } from '../abi.ts';
import { IMPORT_ABOUT, LOCAL_TEMP_1, LOCAL_TEMP_2 } from './calling-convention.ts';
import type { CodeWriter } from './code-writer.ts';
import { INT } from './forms.ts';
import {
  ARRAY_ELEMENTS,
  ARRAY_LENGTH,
  C_CHAIN,
  C_DEPTH,
  C_SHIFT,
  C_SIZE,
  CHAIN_LEN,
  MOST_ELEMENTS,
  OBJECT_ALIGNMENT,
  OBJECT_CLASS,
  OBJECT_LOCK,
  OPCODE_MASK,
  R_CUR,
  R_END,
  R_TID,
} from './guest-layout.ts';
import type { Instruction } from './routine.ts';
import * as Wasm from './wasm-opcodes.ts';

const LOCK_OWNER_MASK = 0xff;
const LOCK_COUNT_ONE = 0x100;

export function writeNewObject(writer: CodeWriter, { address, a, immediate: classRecord }: Instruction): void {
  writer.setResumeAddress(address);
  pushReserved(writer, classRecord, () => writer.constant(writer.guest.read(classRecord + C_SIZE)));
  writer.pop(a, INT);
}

export function writeNewArray(writer: CodeWriter, { address, a, immediate: classRecord }: Instruction): void {
  const { out } = writer;
  writer.setResumeAddress(address);
  writer.push(a, INT);
  writer.constant(MOST_ELEMENTS);
  out.push(Wasm.I32_GT_U);
  writer.leaveIf();
  pushReserved(writer, classRecord, () => {
    writer.push(a, INT);
    writer.constant(writer.guest.read(classRecord + C_SHIFT));
    out.push(Wasm.I32_SHL);
    writer.constant(ARRAY_ELEMENTS + OBJECT_ALIGNMENT - 1);
    out.push(Wasm.I32_ADD);
    writer.constant(-OBJECT_ALIGNMENT);
    out.push(Wasm.I32_AND);
  });
  writer.push(a, INT);
  writer.store(INT, ARRAY_LENGTH);
  out.push(Wasm.LOCAL_GET, LOCAL_TEMP_1);
  writer.pop(a, INT);
}

function pushReserved(writer: CodeWriter, classRecord: number, pushSize: () => void): void {
  const { out } = writer;
  const object = LOCAL_TEMP_1;
  const heapTop = LOCAL_TEMP_2;
  writer.loadFrom(R_CUR);
  out.push(Wasm.LOCAL_TEE, object);
  pushSize();
  out.push(Wasm.I32_ADD, Wasm.LOCAL_TEE, heapTop);
  writer.loadFrom(R_END);
  out.push(Wasm.I32_GT_U);
  writer.leaveIf();
  writer.storeLocalAt(R_CUR, heapTop);
  out.push(Wasm.LOCAL_GET, object);
  writer.constant(classRecord);
  writer.store(INT, OBJECT_CLASS);
  out.push(Wasm.LOCAL_GET, object);
}

export function writeCast(writer: CodeWriter, { address, a, immediate: classRecord }: Instruction): void {
  const { out } = writer;
  const object = LOCAL_TEMP_2;
  writer.setResumeAddress(address);
  writer.push(a, INT);
  out.push(Wasm.LOCAL_TEE, object);
  writer.open(Wasm.IF);
  pushHasAncestor(writer, object, classRecord);
  out.push(Wasm.I32_EQZ);
  writer.open(Wasm.IF);
  pushIsInstance(writer, object, classRecord);
  out.push(Wasm.I32_EQZ);
  writer.leaveIf();
  writer.close();
  writer.close();
}

export function writeInstanceOf(writer: CodeWriter, { a, immediate: classRecord }: Instruction): void {
  const { out } = writer;
  const object = LOCAL_TEMP_2;
  writer.push(a, INT);
  out.push(Wasm.LOCAL_TEE, object, Wasm.IF, Wasm.TYPE_I32);
  if (classRecord) {
    pushHasAncestor(writer, object, classRecord);
    out.push(Wasm.IF, Wasm.TYPE_I32, Wasm.I32_CONST, 1, Wasm.ELSE);
    pushIsInstance(writer, object, classRecord);
    out.push(Wasm.END);
  } else out.push(Wasm.I32_CONST, 0);
  out.push(Wasm.ELSE, Wasm.I32_CONST, 0, Wasm.END);
  writer.pop(a, INT);
}

function pushHasAncestor(writer: CodeWriter, object: number, classRecord: number): void {
  const { out } = writer;
  const depth = writer.guest.read(classRecord + C_DEPTH);
  if (depth >= CHAIN_LEN) {
    out.push(Wasm.I32_CONST, 0);
    return;
  }
  out.push(Wasm.LOCAL_GET, object);
  writer.load(INT, OBJECT_CLASS);
  writer.load(INT, C_CHAIN + depth * 4);
  writer.constant(classRecord);
  out.push(Wasm.I32_EQ);
}

function pushIsInstance(writer: CodeWriter, object: number, classRecord: number): void {
  pushIsInstanceArguments(writer, object);
  writer.constant(classRecord);
  writer.out.push(Wasm.CALL_FUNCTION, IMPORT_ABOUT);
}

export function pushIsInstanceArguments(writer: CodeWriter, object: number): void {
  writer.pushMachine();
  writer.out.push(Wasm.I32_CONST, ABOUT_IS_INSTANCE, Wasm.LOCAL_GET, object);
}

export function writeEnterMonitor(writer: CodeWriter, instruction: Instruction): void {
  const { out } = writer;
  const object = LOCAL_TEMP_1;
  const lock = LOCAL_TEMP_2;
  pushLock(writer, instruction, object);
  out.push(Wasm.LOCAL_TEE, lock);
  writer.open(Wasm.IF);
  pushLockOwner(writer, lock);
  writer.loadFrom(R_TID);
  out.push(Wasm.I32_NE);
  writer.leaveIf();
  writer.close();
  out.push(Wasm.LOCAL_GET, object);
  pushLockOwner(writer, lock);
  out.push(Wasm.I32_EQZ, Wasm.IF, Wasm.TYPE_I32);
  writer.loadFrom(R_TID);
  out.push(Wasm.ELSE, Wasm.LOCAL_GET, lock, Wasm.END);
  writer.constant(LOCK_COUNT_ONE);
  out.push(Wasm.I32_ADD);
  writer.store(INT, OBJECT_LOCK);
}

export function writeLeaveMonitor(writer: CodeWriter, instruction: Instruction): void {
  const { out } = writer;
  const object = LOCAL_TEMP_1;
  const lock = LOCAL_TEMP_2;
  pushLock(writer, instruction, object);
  out.push(Wasm.LOCAL_TEE, lock);
  writer.constant(LOCK_OWNER_MASK);
  out.push(Wasm.I32_AND);
  writer.loadFrom(R_TID);
  out.push(Wasm.I32_EQ);
  writer.open(Wasm.IF);
  out.push(Wasm.LOCAL_GET, object, Wasm.LOCAL_GET, lock);
  writer.constant(-LOCK_COUNT_ONE);
  out.push(Wasm.I32_ADD, Wasm.LOCAL_TEE, lock, Wasm.I32_CONST, 0, Wasm.LOCAL_GET, lock);
  writer.constant(LOCK_COUNT_ONE);
  out.push(Wasm.I32_GE_U, Wasm.SELECT);
  writer.store(INT, OBJECT_LOCK);
  writer.close();
}

function pushLock(writer: CodeWriter, instruction: Instruction, object: number): void {
  writer.pushNonNull(instruction, instruction.a);
  writer.out.push(Wasm.LOCAL_TEE, object);
  writer.load(INT, OBJECT_LOCK);
}

function pushLockOwner(writer: CodeWriter, lock: number): void {
  writer.out.push(Wasm.LOCAL_GET, lock);
  writer.constant(LOCK_OWNER_MASK);
  writer.out.push(Wasm.I32_AND);
}

export function writeClassInitialization(writer: CodeWriter, { address }: Instruction): void {
  writer.setResumeAddress(address);
  writer.loadFrom(address);
  writer.constant(OPCODE_MASK);
  writer.out.push(Wasm.I32_AND);
  writer.leaveIf();
}
