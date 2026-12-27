import { openBuiltInMethod } from './built-in-methods.ts';
import {
  DIRECT_ARGUMENTS,
  IMPORT_NATIVE,
  LOCAL_FRAME_POINTER,
  LOCAL_RESUME_AT,
  LOCAL_TEMP_1,
  LOCAL_TEMP_2,
  LOCAL_TEMP_3,
  PARAM_BUDGET,
  PARAM_FRAME,
} from './calling-convention.ts';
import type { CodeWriter } from './code-writer.ts';
import { INT, isHighHalf, isLowHalf, LONG } from './forms.ts';
import {
  C_VTABLE,
  INSTRUCTION_BYTES,
  INTERFACE_CACHE,
  INTERFACE_CACHE_LINES,
  M_CODE,
  M_HOT,
  M_LOCALS,
  OBJECT_CLASS,
  R_A,
  R_FP,
  R_LEFT,
  R_PC,
} from './guest-layout.ts';
import * as Op from './opcodes.ts';
import type { Instruction } from './routine.ts';
import * as Wasm from './wasm-opcodes.ts';
import { appendUnsigned } from './wasm-encoding.ts';

export function writeNativeMethod(writer: CodeWriter, instruction: Instruction): void {
  const { address, immediate: nativeId, argumentWords } = instruction;
  const { out, routine } = writer;
  if (!nativeId) return;
  const builtIn = writer.guest.builtInKind(nativeId);
  if (builtIn) openBuiltInMethod(writer, builtIn, 0, argumentWords, false);
  writer.saveUnsavedWords();
  writer.setResumeAddress(address + INSTRUCTION_BYTES);
  writer.storeLocalAt(R_PC, LOCAL_RESUME_AT);
  writer.storeLocalAt(R_FP, PARAM_FRAME);
  writer.pushMachine();
  writer.constant(nativeId);
  out.push(Wasm.CALL_FUNCTION, IMPORT_NATIVE, Wasm.IF, Wasm.NO_RESULT);
  writer.storeLocalAt(R_LEFT, PARAM_BUDGET);
  writer.pushEmptyAnswer();
  out.push(Wasm.RETURN, Wasm.END);
  writer.forgetWordsFrom(0);
  if (!builtIn) return;
  if (routine.resultWords) writer.fetch(0, INT);
  writer.close();
  if (routine.resultWords) writer.dirty[0] = 1;
}

export function writeCall(writer: CodeWriter, instruction: Instruction): void {
  const { op, address, a, immediate, argumentWords, resultWords } = instruction;
  const { out, guest } = writer;
  const isKnownMethod = op === Op.CALL || op === Op.CALLN;
  const code = isKnownMethod ? guest.codeOf(immediate) : 0;
  const builtIn = code && guest.opcodeAt(code) === Op.NATIVE ? guest.builtInKind(guest.read(code + 4)) : 0;
  writer.hasCalls = true;
  saveIndirectArguments(writer, instruction);
  writer.setResumeAddress(address);
  if (op !== Op.CALL) writer.pushNonNull(instruction, a);
  const functionInModule = code && !writer.isRehearsal ? writer.functionOf(immediate) : -1;
  if (op === Op.CALLN) out.push(Wasm.DROP);
  if (op === Op.CALLV) findVirtualMethod(writer, instruction.b);
  if (op === Op.CALLI) findInterfaceMethod(writer, immediate);
  if (builtIn) openBuiltInMethod(writer, builtIn, a, argumentWords, true);

  const pushMethod = () => {
    if (isKnownMethod) writer.constant(immediate);
    else out.push(Wasm.LOCAL_GET, LOCAL_TEMP_1);
  };
  if (functionInModule < 0) findTranslation(writer, resultWords, pushMethod);
  out.push(Wasm.LOCAL_GET, PARAM_BUDGET, Wasm.I32_CONST, 1, Wasm.I32_SUB, Wasm.LOCAL_TEE, PARAM_BUDGET, Wasm.I32_EQZ);
  writer.leaveIf();
  if (code) storeReturnAddress(writer, instruction, a + (guest.read(immediate + M_LOCALS) >> 2));
  else storeReturnAddressPastLocals(writer, instruction, pushMethod);

  out.push(Wasm.LOCAL_GET, PARAM_FRAME);
  writer.constant(a * 4);
  out.push(Wasm.I32_ADD, Wasm.LOCAL_GET, PARAM_BUDGET);
  for (let i = 0; i < DIRECT_ARGUMENTS; i++)
    if (i < argumentWords) writer.push(a + i, INT);
    else out.push(Wasm.I32_CONST, 0);
  if (functionInModule < 0) out.push(Wasm.LOCAL_GET, LOCAL_TEMP_2, Wasm.CALL_INDIRECT, resultWords, 0);
  else {
    out.push(Wasm.CALL_FUNCTION);
    appendUnsigned(out, functionInModule);
  }

  const resultForm = resultWords === 1 ? INT : LONG;
  if (resultWords) writer.popIntoLocal(a, resultForm);
  writer.forgetWordsFrom(a);
  out.push(Wasm.LOCAL_TEE, PARAM_BUDGET, Wasm.I32_EQZ);
  writer.leaveIf(true);
  if (builtIn) writer.close();
  if (resultWords) writer.hold(a, resultForm, 1);
}

function saveIndirectArguments(writer: CodeWriter, { a, argumentWords }: Instruction): void {
  const { forms, dirty } = writer;
  if (isHighHalf(forms[a])) writer.splitPairOf(a);
  for (let word = a + DIRECT_ARGUMENTS; word < a + argumentWords; word++) {
    if (!dirty[word]) continue;
    const form = forms[word]!;
    writer.save(word, form);
    dirty[word] = 0;
    if (isLowHalf(form)) dirty[word + 1] = 0;
    else if (isHighHalf(form)) dirty[word - 1] = 0;
  }
}

function findVirtualMethod(writer: CodeWriter, slot: number): void {
  writer.load(INT, OBJECT_CLASS);
  writer.load(INT, C_VTABLE + slot * 4);
  writer.out.push(Wasm.LOCAL_SET, LOCAL_TEMP_1);
}

function findInterfaceMethod(writer: CodeWriter, selector: number): void {
  const { out } = writer;
  const line = LOCAL_TEMP_1;
  const receiverClass = LOCAL_TEMP_2;
  writer.load(INT, OBJECT_CLASS);
  out.push(Wasm.LOCAL_TEE, receiverClass, Wasm.I32_CONST, 3, Wasm.I32_SHR_U);
  writer.constant(Math.imul(selector, 31));
  out.push(Wasm.I32_XOR);
  writer.constant(INTERFACE_CACHE_LINES - 1);
  out.push(Wasm.I32_AND, Wasm.I32_CONST, 4, Wasm.I32_SHL, Wasm.LOCAL_TEE, line);
  writer.load(INT, INTERFACE_CACHE);
  out.push(Wasm.LOCAL_GET, receiverClass, Wasm.I32_NE);
  writer.leaveIf();
  out.push(Wasm.LOCAL_GET, line);
  writer.load(INT, INTERFACE_CACHE + 4);
  writer.constant(selector);
  out.push(Wasm.I32_NE);
  writer.leaveIf();
  out.push(Wasm.LOCAL_GET, line);
  writer.load(INT, INTERFACE_CACHE + 8);
  out.push(Wasm.LOCAL_SET, LOCAL_TEMP_1);
}

function findTranslation(writer: CodeWriter, resultWords: number, pushMethod: () => void): void {
  const { out } = writer;
  const place = LOCAL_TEMP_2;
  pushMethod();
  writer.load(INT, M_HOT);
  out.push(Wasm.LOCAL_TEE, place, Wasm.I32_EQZ);
  writer.open(Wasm.IF);
  pushMethod();
  writer.load(INT, M_CODE);
  out.push(Wasm.I32_EQZ);
  writer.leaveIf();
  out.push(Wasm.I32_CONST, 0);
  pushMethod();
  writer.store(INT, R_A);
  out.push(Wasm.I32_CONST, resultWords, Wasm.LOCAL_SET, place);
  writer.close();
}

function storeReturnAddress(writer: CodeWriter, { address }: Instruction, link: number): void {
  const { out } = writer;
  out.push(Wasm.LOCAL_GET, LOCAL_FRAME_POINTER);
  writer.constant(address + INSTRUCTION_BYTES);
  writer.storeInFrame(link, INT);
  out.push(Wasm.LOCAL_GET, LOCAL_FRAME_POINTER, Wasm.LOCAL_GET, PARAM_FRAME);
  writer.storeInFrame(link + 1, INT);
}

function storeReturnAddressPastLocals(writer: CodeWriter, { address, a }: Instruction, pushMethod: () => void): void {
  const { out } = writer;
  const callerFramePlusLocals = LOCAL_TEMP_3;
  out.push(Wasm.LOCAL_GET, LOCAL_FRAME_POINTER);
  pushMethod();
  writer.load(INT, M_LOCALS);
  out.push(Wasm.I32_ADD, Wasm.LOCAL_TEE, callerFramePlusLocals);
  writer.constant(address + INSTRUCTION_BYTES);
  writer.storeInFrame(a, INT);
  out.push(Wasm.LOCAL_GET, callerFramePlusLocals, Wasm.LOCAL_GET, PARAM_FRAME);
  writer.storeInFrame(a + 1, INT);
}
