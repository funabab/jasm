import { DOUBLE, FLOAT, INT, LONG, NONE, wordsOf } from './forms.ts';
import * as Op from './opcodes.ts';
import type { Instruction } from './routine.ts';

type Operands = [firstOp: number, lastOp: number, written: number, readAtA: number, readAtB: number, readAtC: number];
const OPERANDS: Operands[] = [
  [Op.MOV, Op.MOV, INT, NONE, INT, NONE],
  [Op.MOV2, Op.MOV2, LONG, NONE, LONG, NONE],
  [Op.CONST, Op.CONST, INT, NONE, NONE, NONE],
  [Op.ADD, Op.USHR, INT, NONE, INT, INT],
  [Op.ADDI, Op.NEG, INT, NONE, INT, NONE],
  [Op.LADD, Op.LXOR, LONG, NONE, LONG, LONG],
  [Op.LSHL, Op.LUSHR, LONG, NONE, LONG, INT],
  [Op.LNEG, Op.LNEG, LONG, NONE, LONG, NONE],
  [Op.FADD, Op.FREM, FLOAT, NONE, FLOAT, FLOAT],
  [Op.FNEG, Op.FNEG, FLOAT, NONE, FLOAT, NONE],
  [Op.DADD, Op.DREM, DOUBLE, NONE, DOUBLE, DOUBLE],
  [Op.DNEG, Op.DNEG, DOUBLE, NONE, DOUBLE, NONE],
  [Op.I2L, Op.I2L, LONG, NONE, INT, NONE],
  [Op.I2F, Op.I2F, FLOAT, NONE, INT, NONE],
  [Op.I2D, Op.I2D, DOUBLE, NONE, INT, NONE],
  [Op.L2I, Op.L2I, INT, NONE, INT, NONE],
  [Op.L2F, Op.L2F, FLOAT, NONE, LONG, NONE],
  [Op.L2D, Op.L2D, DOUBLE, NONE, LONG, NONE],
  [Op.F2I, Op.F2I, INT, NONE, FLOAT, NONE],
  [Op.F2L, Op.F2L, LONG, NONE, FLOAT, NONE],
  [Op.F2D, Op.F2D, DOUBLE, NONE, FLOAT, NONE],
  [Op.D2I, Op.D2I, INT, NONE, DOUBLE, NONE],
  [Op.D2L, Op.D2L, LONG, NONE, DOUBLE, NONE],
  [Op.D2F, Op.D2F, FLOAT, NONE, DOUBLE, NONE],
  [Op.I2B, Op.I2S, INT, NONE, INT, NONE],
  [Op.LCMP, Op.LCMP, INT, NONE, LONG, LONG],
  [Op.FCMPL, Op.FCMPG, INT, NONE, FLOAT, FLOAT],
  [Op.DCMPL, Op.DCMPG, INT, NONE, DOUBLE, DOUBLE],
  [Op.JEQ, Op.JLE, NONE, INT, INT, NONE],
  [Op.JEQI, Op.JLEI, NONE, INT, NONE, NONE],
  [Op.LD8, Op.LD32, INT, NONE, INT, INT],
  [Op.LD64, Op.LD64, LONG, NONE, INT, INT],
  [Op.ST8, Op.ST32, NONE, INT, INT, INT],
  [Op.ST64, Op.ST64, NONE, LONG, INT, INT],
  [Op.STA, Op.STA, NONE, INT, INT, INT],
  [Op.LEN, Op.GET, INT, NONE, INT, NONE],
  [Op.GET2, Op.GET2, LONG, NONE, INT, NONE],
  [Op.PUT, Op.PUT, NONE, INT, INT, NONE],
  [Op.PUT2, Op.PUT2, NONE, LONG, INT, NONE],
  [Op.GETS, Op.GETS, INT, NONE, NONE, NONE],
  [Op.GETS2, Op.GETS2, LONG, NONE, NONE, NONE],
  [Op.PUTS, Op.PUTS, NONE, INT, NONE, NONE],
  [Op.PUTS2, Op.PUTS2, NONE, LONG, NONE, NONE],
  [Op.RET1, Op.RET1, NONE, INT, NONE, NONE],
  [Op.RET2, Op.RET2, NONE, LONG, NONE, NONE],
  [Op.NEW, Op.NEW, INT, NONE, NONE, NONE],
  [Op.NEWA, Op.NEWA, INT, INT, NONE, NONE],
  [Op.CAST, Op.CAST, NONE, INT, NONE, NONE],
  [Op.INST, Op.INST, INT, INT, NONE, NONE],
  [Op.THROW, Op.LSWITCH, NONE, INT, NONE, NONE],
  [Op.JSUB, Op.JSUB, INT, NONE, NONE, NONE],
  [Op.RSUB, Op.RSUB, NONE, INT, NONE, NONE],
];
const operandsByOp: Operands[] = [];
for (const operands of OPERANDS) for (let op = operands[0]; op <= operands[1]; op++) operandsByOp[op] = operands;

export const operandsOf = (op: number): Operands => operandsByOp[op]!;

type Visit = (word: number) => void;
const visitRange = (visit: Visit, first: number, count: number) => {
  for (let i = 0; i < count; i++) visit(first + i);
};

export function forEachReadWord({ op, a, b, c, argumentWords, resultWords }: Instruction, visit: Visit): void {
  const operands = operandsByOp[op];
  if (operands) {
    visitRange(visit, a, wordsOf(operands[3]));
    visitRange(visit, b, wordsOf(operands[4]));
    visitRange(visit, c, wordsOf(operands[5]));
  } else if (op === Op.MULTI) {
    visitRange(visit, a, b);
    visit(c);
  } else if (op >= Op.CALL && op <= Op.CALLI) visitRange(visit, a, argumentWords);
  else if (op === Op.NATIVE) visitRange(visit, 0, argumentWords);
  else if (op === Op.RET) visitRange(visit, 0, resultWords);
}

export function forEachWrittenWord({ op, a, resultWords }: Instruction, visit: Visit): void {
  const operands = operandsByOp[op];
  if (operands) visitRange(visit, a, wordsOf(operands[2]));
  else if (op >= Op.CALL && op <= Op.CALLI) visitRange(visit, a, resultWords);
}

export const canLeave = (op: number): boolean =>
  op === Op.DIV ||
  op === Op.REM ||
  op === Op.LDIV ||
  op === Op.LREM ||
  (op >= Op.LD8 && op <= Op.PUT2) ||
  (op >= Op.CALL && op <= Op.CALLI) ||
  (op >= Op.NATIVE && op <= Op.LEAVE) ||
  op === Op.INIT ||
  op === Op.BAD ||
  op === Op.RSUB;

export const endsBlock = (op: number): boolean =>
  (op >= Op.JEQ && op <= Op.JBACK) ||
  (op >= Op.RET && op <= Op.RET2) ||
  op === Op.MULTI ||
  op === Op.THROW ||
  (op >= Op.TSWITCH && op <= Op.LSWITCH) ||
  (op >= Op.BAD && op <= Op.HOT);
