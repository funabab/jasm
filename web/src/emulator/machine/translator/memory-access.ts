import { IMPORT_ABOUT, LOCAL_TEMP_1, LOCAL_TEMP_2, LOCAL_TEMP_3 } from './calling-convention.ts';
import type { CodeWriter } from './code-writer.ts';
import { INT, LONG } from './forms.ts';
import { ARRAY_ELEMENTS, ARRAY_LENGTH, C_ELEM, OBJECT_CLASS } from './guest-layout.ts';
import { pushIsInstanceArguments } from './objects.ts';
import * as Op from './opcodes.ts';
import { NO_VALUE, type Instruction } from './routine.ts';
import * as Wasm from './wasm-opcodes.ts';

type ElementAccess = [op: number, form: number, shift: number, alignment: number, opcode: number];
const ELEMENT_ACCESSES: ElementAccess[] = [
  [Op.LD8, INT, 0, 0, Wasm.I32_LOAD8_S],
  [Op.LD16, INT, 1, 1, Wasm.I32_LOAD16_S],
  [Op.LDU16, INT, 1, 1, Wasm.I32_LOAD16_U],
  [Op.LD32, INT, 2, 2, Wasm.I32_LOAD],
  [Op.LD64, LONG, 3, 2, Wasm.I64_LOAD],
  [Op.ST8, INT, 0, 0, Wasm.I32_STORE8],
  [Op.ST16, INT, 1, 1, Wasm.I32_STORE16],
  [Op.ST32, INT, 2, 2, Wasm.I32_STORE],
  [Op.ST64, LONG, 3, 2, Wasm.I64_STORE],
];

export function writeMemoryAccess(writer: CodeWriter, instruction: Instruction): void {
  const { op, a, b, c, immediate } = instruction;
  const { out } = writer;
  switch (op) {
    case Op.STA:
      writeReferenceStore(writer, instruction);
      return;
    case Op.LEN:
      writeFieldRead(writer, instruction, INT, ARRAY_LENGTH);
      return;
    case Op.GET:
      writeFieldRead(writer, instruction, INT, c);
      return;
    case Op.GET2:
      writeFieldRead(writer, instruction, LONG, c);
      return;
    case Op.PUT:
    case Op.PUT2: {
      const isPair = op === Op.PUT2;
      const form = isPair ? writer.naturalPairForm(a) : writer.naturalForm(a);
      writer.pushNonNull(instruction, b);
      writer.push(a, form);
      writer.store(form, c);
      rememberValue(writer, instruction, isPair ? LONG : INT);
      return;
    }
    case Op.GETS:
    case Op.GETS2: {
      const form = op === Op.GETS ? INT : LONG;
      pushValue(writer, instruction, () => {
        out.push(Wasm.I32_CONST, 0);
        writer.load(form, immediate);
      });
      writer.pop(a, form);
      return;
    }
    case Op.PUTS:
    case Op.PUTS2: {
      const form = op === Op.PUTS ? INT : LONG;
      out.push(Wasm.I32_CONST, 0);
      writer.push(a, form);
      writer.store(form, immediate);
      rememberValue(writer, instruction, form);
      return;
    }
    default:
      writeElementAccess(writer, instruction);
  }
}

function writeElementAccess(writer: CodeWriter, instruction: Instruction): void {
  const { op, a } = instruction;
  const [, form, shift, alignment, opcode] = ELEMENT_ACCESSES[op - Op.LD8]!;
  pushElementAddress(writer, instruction, shift);
  if (op >= Op.ST8) writer.push(a, form);
  writer.out.push(opcode);
  writer.guestOffset(ARRAY_ELEMENTS, alignment);
  if (op < Op.ST8) writer.pop(a, form);
}

function writeFieldRead(writer: CodeWriter, instruction: Instruction, form: number, offset: number): void {
  const { a, b } = instruction;
  writer.leaveIfNull(instruction, b);
  pushValue(writer, instruction, () => {
    writer.push(b, INT);
    writer.load(form, offset);
  });
  writer.pop(a, form);
}

function pushValue(writer: CodeWriter, { value, isValueHeld }: Instruction, load: () => void): void {
  if (isValueHeld) writer.accessValue(Wasm.LOCAL_GET, value);
  else {
    load();
    writer.accessValue(Wasm.LOCAL_TEE, value);
  }
}

function rememberValue(writer: CodeWriter, { a, value }: Instruction, form: number): void {
  if (value === NO_VALUE) return;
  writer.push(a, form);
  writer.accessValue(Wasm.LOCAL_SET, value);
}

function pushElementAddress(writer: CodeWriter, instruction: Instruction, shift: number): void {
  const { address, b, c, isChecked } = instruction;
  const { out } = writer;
  if (!isChecked) {
    writer.setResumeAddress(address);
    writer.push(c, INT);
    pushValue(writer, instruction, () => {
      writer.push(b, INT);
      writer.load(INT, ARRAY_LENGTH);
    });
    out.push(Wasm.I32_GE_U);
    writer.leaveIf();
  }
  writer.push(b, INT);
  writer.push(c, INT);
  if (shift) out.push(Wasm.I32_CONST, shift, Wasm.I32_SHL);
  out.push(Wasm.I32_ADD);
}

function writeReferenceStore(writer: CodeWriter, instruction: Instruction): void {
  const { out } = writer;
  const elementAddress = LOCAL_TEMP_1;
  const stored = LOCAL_TEMP_2;
  const elementClass = LOCAL_TEMP_3;
  pushElementAddress(writer, instruction, 2);
  out.push(Wasm.LOCAL_SET, elementAddress);
  writer.push(instruction.a, INT);
  out.push(Wasm.LOCAL_TEE, stored);
  writer.open(Wasm.IF);
  out.push(Wasm.LOCAL_GET, stored);
  writer.load(INT, OBJECT_CLASS);
  writer.push(instruction.b, INT);
  writer.load(INT, OBJECT_CLASS);
  writer.load(INT, C_ELEM);
  out.push(Wasm.LOCAL_TEE, elementClass, Wasm.I32_NE);
  writer.open(Wasm.IF);
  writer.setResumeAddress(instruction.address);
  pushIsInstanceArguments(writer, stored);
  out.push(Wasm.LOCAL_GET, elementClass, Wasm.CALL_FUNCTION, IMPORT_ABOUT, Wasm.I32_EQZ);
  writer.leaveIf();
  writer.close();
  writer.close();
  out.push(Wasm.LOCAL_GET, elementAddress, Wasm.LOCAL_GET, stored);
  writer.store(INT, ARRAY_ELEMENTS);
}
