import { IMPORT_REMAINDER, LOCAL_TEMP_LONG } from './calling-convention.ts';
import type { CodeWriter } from './code-writer.ts';
import { FLOAT, IN_MEMORY, INT, LONG } from './forms.ts';
import * as Op from './opcodes.ts';
import { operandsOf } from './operands.ts';
import type { Instruction } from './routine.ts';
import * as Wasm from './wasm-opcodes.ts';

const CODE: Record<number, number[]> = {
  [Op.ADD]: [Wasm.I32_ADD],
  [Op.SUB]: [Wasm.I32_SUB],
  [Op.MUL]: [Wasm.I32_MUL],
  [Op.AND]: [Wasm.I32_AND],
  [Op.OR]: [Wasm.I32_OR],
  [Op.XOR]: [Wasm.I32_XOR],
  [Op.SHL]: [Wasm.I32_SHL],
  [Op.SHR]: [Wasm.I32_SHR_S],
  [Op.USHR]: [Wasm.I32_SHR_U],
  [Op.ADDI]: [Wasm.I32_ADD],
  [Op.MULI]: [Wasm.I32_MUL],
  [Op.ANDI]: [Wasm.I32_AND],
  [Op.SHLI]: [Wasm.I32_SHL],
  [Op.SHRI]: [Wasm.I32_SHR_S],
  [Op.USHRI]: [Wasm.I32_SHR_U],
  [Op.NEG]: [Wasm.I32_SUB],
  [Op.LADD]: [Wasm.I64_ADD],
  [Op.LSUB]: [Wasm.I64_SUB],
  [Op.LMUL]: [Wasm.I64_MUL],
  [Op.LAND]: [Wasm.I64_AND],
  [Op.LOR]: [Wasm.I64_OR],
  [Op.LXOR]: [Wasm.I64_XOR],
  [Op.LSHL]: [Wasm.I64_EXTEND_I32_S, Wasm.I64_SHL],
  [Op.LSHR]: [Wasm.I64_EXTEND_I32_S, Wasm.I64_SHR_S],
  [Op.LUSHR]: [Wasm.I64_EXTEND_I32_S, Wasm.I64_SHR_U],
  [Op.LNEG]: [Wasm.I64_SUB],
  [Op.FADD]: [Wasm.F32_ADD],
  [Op.FSUB]: [Wasm.F32_SUB],
  [Op.FMUL]: [Wasm.F32_MUL],
  [Op.FDIV]: [Wasm.F32_DIV],
  [Op.FNEG]: [Wasm.F32_NEG],
  [Op.DADD]: [Wasm.F64_ADD],
  [Op.DSUB]: [Wasm.F64_SUB],
  [Op.DMUL]: [Wasm.F64_MUL],
  [Op.DDIV]: [Wasm.F64_DIV],
  [Op.DREM]: [Wasm.CALL_FUNCTION, IMPORT_REMAINDER],
  [Op.DNEG]: [Wasm.F64_NEG],
  [Op.I2L]: [Wasm.I64_EXTEND_I32_S],
  [Op.I2F]: [Wasm.F32_CONVERT_I32_S],
  [Op.I2D]: [Wasm.F64_CONVERT_I32_S],
  [Op.L2I]: [],
  [Op.L2F]: [Wasm.F32_CONVERT_I64_S],
  [Op.L2D]: [Wasm.F64_CONVERT_I64_S],
  [Op.F2I]: [Wasm.EXTENDED, Wasm.I32_TRUNC_SAT_F32_S],
  [Op.F2L]: [Wasm.EXTENDED, Wasm.I64_TRUNC_SAT_F32_S],
  [Op.F2D]: [Wasm.F64_PROMOTE_F32],
  [Op.D2I]: [Wasm.EXTENDED, Wasm.I32_TRUNC_SAT_F64_S],
  [Op.D2L]: [Wasm.EXTENDED, Wasm.I64_TRUNC_SAT_F64_S],
  [Op.D2F]: [Wasm.F32_DEMOTE_F64],
  [Op.I2B]: [Wasm.I32_EXTEND8_S],
  [Op.I2C]: [Wasm.I32_AND],
  [Op.I2S]: [Wasm.I32_EXTEND16_S],
};

type Comparison = [isGreater: number[], isLess: number[]];
const COMPARISONS: Record<number, Comparison> = {
  [Op.LCMP]: [[Wasm.I64_GT_S], [Wasm.I64_LT_S]],
  [Op.FCMPL]: [[Wasm.F32_GT], [Wasm.F32_GE, Wasm.I32_EQZ]],
  [Op.FCMPG]: [[Wasm.F32_LE, Wasm.I32_EQZ], [Wasm.F32_LT]],
  [Op.DCMPL]: [[Wasm.F64_GT], [Wasm.F64_GE, Wasm.I32_EQZ]],
  [Op.DCMPG]: [[Wasm.F64_LE, Wasm.I32_EQZ], [Wasm.F64_LT]],
};

export function writeArithmetic(writer: CodeWriter, instruction: Instruction): void {
  const { op, a, b, c, immediate } = instruction;
  const { out } = writer;
  const [, , result, , left, right] = operandsOf(op);
  const comparison = COMPARISONS[op];
  if (op === Op.DIV || op === Op.REM) writeIntDivision(writer, instruction);
  else if (op === Op.LDIV || op === Op.LREM) writeLongDivision(writer, instruction);
  else if (op === Op.FREM) writeFloatRemainder(writer, instruction);
  else if (comparison) {
    for (const test of comparison) {
      writer.push(b, left);
      writer.push(c, right);
      out.push(...test);
    }
    out.push(Wasm.I32_SUB);
    writer.pop(a, result);
  } else {
    if (op === Op.NEG) out.push(Wasm.I32_CONST, 0);
    if (op === Op.LNEG) out.push(Wasm.I64_CONST, 0);
    writer.push(b, left);
    if (right) writer.push(c, right);
    if (op >= Op.ADDI && op <= Op.USHRI) writer.constant(immediate >> 16);
    if (op === Op.I2C) writer.constant(0xffff);
    out.push(...CODE[op]!);
    writer.pop(a, result);
  }
}

function writeFloatRemainder(writer: CodeWriter, { a, b, c }: Instruction): void {
  const { out } = writer;
  writer.push(b, FLOAT);
  out.push(Wasm.F64_PROMOTE_F32);
  writer.push(c, FLOAT);
  out.push(Wasm.F64_PROMOTE_F32, Wasm.CALL_FUNCTION, IMPORT_REMAINDER, Wasm.F32_DEMOTE_F64);
  writer.pop(a, FLOAT);
}

function writeIntDivision(writer: CodeWriter, { address, op, a, b, c }: Instruction): void {
  const { out } = writer;
  if (writer.forms[b] === IN_MEMORY) writer.fetch(b, INT);
  writer.setResumeAddress(address);
  writer.push(c, INT);
  out.push(Wasm.I32_EQZ);
  writer.leaveIf();
  writer.push(c, INT);
  out.push(Wasm.I32_CONST, Wasm.MINUS_ONE, Wasm.I32_EQ, Wasm.IF, Wasm.TYPE_I32, Wasm.I32_CONST, 0);
  if (op === Op.DIV) {
    writer.push(b, INT);
    out.push(Wasm.I32_SUB);
  }
  out.push(Wasm.ELSE);
  writer.push(b, INT);
  writer.push(c, INT);
  out.push(op === Op.DIV ? Wasm.I32_DIV_S : Wasm.I32_REM_S, Wasm.END);
  writer.pop(a, INT);
}

function writeLongDivision(writer: CodeWriter, { address, op, a, b, c }: Instruction): void {
  const { out } = writer;
  writer.setResumeAddress(address);
  writer.push(c, LONG);
  out.push(Wasm.I64_EQZ);
  writer.leaveIf();
  writer.push(b, LONG);
  out.push(Wasm.LOCAL_SET, LOCAL_TEMP_LONG);
  writer.push(c, LONG);
  out.push(Wasm.I64_CONST, Wasm.MINUS_ONE, Wasm.I64_EQ, Wasm.IF, Wasm.TYPE_I64, Wasm.I64_CONST, 0);
  if (op === Op.LDIV) out.push(Wasm.LOCAL_GET, LOCAL_TEMP_LONG, Wasm.I64_SUB);
  out.push(Wasm.ELSE, Wasm.LOCAL_GET, LOCAL_TEMP_LONG);
  writer.push(c, LONG);
  out.push(op === Op.LDIV ? Wasm.I64_DIV_S : Wasm.I64_REM_S, Wasm.END);
  writer.pop(a, LONG);
}
