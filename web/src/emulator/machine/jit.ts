// Translates the code a game spends its time in to WebAssembly while it runs.
//
// The core interprets register code (core/op.blood). It notices which loops and methods are
// running at the end of most short stretches of work and hands them over (jm_advance answers -1).
// Here each becomes a function over the same guest memory: (fp, left, a, b, c, d) -> left, result.
// `fp` is the frame, `left` the budget and a to d the first four words of the arguments, which
// are not in the frame then. It answers what is left of the budget when the method returned, or
// 0 when it left early: the guest's registers then hold where the interpreter goes on. Leaving is
// always possible, before any instruction, so whatever is rare or complicated (an exception,
// a full heap, a class not yet initialised) is simply left to the interpreter.
//
// Arguments and results go by way of WebAssembly's own, not through the frame, because of phones:
// their processors take five times as long as a laptop's to read back what was just written.
//
// Budget is spent at the same places in the same way, so a game plays the same to the last
// picture with and without this file. tools/emulator/compare-builds.ts checks that.

import type { Abi } from './abi.ts';

// Addresses in guest memory: core/mem.blood and core/class.blood.
const R_PC = 16;
const R_FP = 20;
const R_A = 24;
const R_B = 28;
const R_LIMIT = 32;
const R_CUR = 36;
const R_END = 40;
const R_TID = 44;
const R_LEFT = 56;
const R_DEEP = 60;
const M_CODE = 0;
const M_LOCALS = 4;
const M_FRAME = 8;
const M_HOT = 16;
const M_SHAPE = 20;
const C_SIZE = 4;
const C_ELEM = 16;
const C_SHIFT = 20;
const C_DEPTH = 24;
const C_CHAIN = 28;
const CHAIN = 12;
const C_VTABLE = 76;
const G_COLOR = 40; // core/nat_lcdui.blood
const LINES = 0xf00000 - 256 * 16; // the cache of interface calls, core/exec.blood

// core/op.blood. Exported because some of them stand here only for the count.
export const [
  NOP,
  MOV,
  MOV2,
  CONST,
  ADD,
  SUB,
  MUL,
  DIV,
  REM,
  AND,
  OR,
  XOR,
  SHL,
  SHR,
  USHR,
  ADDI,
  MULI,
  ANDI,
  SHLI,
  SHRI,
  USHRI,
  NEG,
  LADD,
  LSUB,
  LMUL,
  LDIV,
  LREM,
  LAND,
  LOR,
  LXOR,
  LSHL,
  LSHR,
  LUSHR,
  LNEG,
  FADD,
  FSUB,
  FMUL,
  FDIV,
  FREM,
  FNEG,
  DADD,
  DSUB,
  DMUL,
  DDIV,
  DREM,
  DNEG,
  I2L,
  I2F,
  I2D,
  L2I,
  L2F,
  L2D,
  F2I,
  F2L,
  F2D,
  D2I,
  D2L,
  D2F,
  I2B,
  I2C,
  I2S,
  LCMP,
  FCMPL,
  FCMPG,
  DCMPL,
  DCMPG,
  JEQ,
  JNE,
  JLT,
  JGE,
  JGT,
  JLE,
  JEQI,
  JNEI,
  JLTI,
  JGEI,
  JGTI,
  JLEI,
  JMP,
  JBACK,
  LD8,
  LD16,
  LDU16,
  LD32,
  LD64,
  ST8,
  ST16,
  ST32,
  ST64,
  STA,
  LEN,
  GET,
  GET2,
  PUT,
  PUT2,
  GETS,
  GETS2,
  PUTS,
  PUTS2,
  CALL,
  CALLN,
  CALLV,
  CALLI,
  RET,
  RET1,
  RET2,
  NATIVE,
  NEW,
  NEWA,
  MULTI,
  CAST,
  INST,
  THROW,
  ENTER,
  LEAVE,
  TSWITCH,
  LSWITCH,
  INIT,
  BAD,
  JSUB,
  RSUB,
  EXIT,
  THREAD_END,
  HOT,
] = Array(124).keys();
// Those that begin or end a range below. For all tsc knows the list could be shorter than its names;
// what comes after this may rely on them, and `words` and `Func` are constants so that they come after it.
if (
  ADD === undefined ||
  USHR === undefined ||
  ADDI === undefined ||
  USHRI === undefined ||
  LADD === undefined ||
  LMUL === undefined ||
  LAND === undefined ||
  LXOR === undefined ||
  LSHL === undefined ||
  LUSHR === undefined ||
  FADD === undefined ||
  FDIV === undefined ||
  FREM === undefined ||
  DADD === undefined ||
  DDIV === undefined ||
  DREM === undefined ||
  I2B === undefined ||
  I2S === undefined ||
  JEQ === undefined ||
  JLE === undefined ||
  JEQI === undefined ||
  JLEI === undefined ||
  JBACK === undefined ||
  LD8 === undefined ||
  LD32 === undefined ||
  LD64 === undefined ||
  ST8 === undefined ||
  ST32 === undefined ||
  STA === undefined ||
  PUT2 === undefined ||
  CALL === undefined ||
  CALLI === undefined ||
  RET === undefined ||
  RET2 === undefined ||
  NATIVE === undefined ||
  LEAVE === undefined ||
  TSWITCH === undefined ||
  LSWITCH === undefined ||
  BAD === undefined ||
  HOT === undefined
)
  throw new Error('opcodes without a number');

// WebAssembly opcodes.
const I32 = 0x7f;
const I64 = 0x7e;
const F32 = 0x7d;
const F64 = 0x7c;
const BLOCK = 0x02;
const LOOP = 0x03;
const IF = 0x04;
const ELSE = 0x05;
const END = 0x0b;
const BR = 0x0c;
const BR_IF = 0x0d;
const BR_TABLE = 0x0e;
const RETURN = 0x0f;
const CALLF = 0x10;
const CALLT = 0x11;
const SELECT = 0x1b;
const GETL = 0x20;
const SETL = 0x21;
const TEE = 0x22;
const LOADI = 0x28;
const LOADL = 0x29;
const LOADF = 0x2a;
const LOADD = 0x2b;
const STOREI = 0x36;
const STOREL = 0x37;
const STOREF = 0x38;
const STORED = 0x39;
const KI = 0x41;
const KL = 0x42;
const EQZ = 0x45;
const EQ = 0x46;
const NE = 0x47;
const LTS = 0x48;
const GTS = 0x4a;
const GTU = 0x4b;
const LES = 0x4c;
const GES = 0x4e;
const GEU = 0x4f;

// How a word of the frame is held: in memory only, or in a local as an int, a float, or the
// lower or upper half of a long or a double. MIX has to stay in memory where paths meet.
const MEM = 0;
const INT = 1;
const FLT = 2;
const LNG = 3;
const LNG2 = 4;
const DBL = 5;
const DBL2 = 6;
const MIX = 7;

const MOST = 4000; // instructions in one function; what lies beyond is left to the interpreter
const BATCH = 12;
const FULL = 3000; // functions compiled together, and the instructions after which no more join
const IMPORTS = 3; // functions brought in: native, about, rem
const WORDS = 4; // of the arguments that are handed over directly
// Locals of a function after its six parameters: where the interpreter goes on, four for passing
// use, and the address of the frame in the module's memory.
const PC = 6;
const X = 7;
const Y = 8;
const Z = 9;
const L = 10;
const FRAME = 11;
// Kinds of values that are remembered, see `know`: static variables and fields of one word and of
// two, lengths of arrays, and an index that is good for an array.
const STATIC = 1;
const STATIC2 = 2;
const FIELD = 3;
const FIELD2 = 4;
const LENGTH = 5;
const INDEX = 6;
const LIFTS = 12; // values read ahead of one loop
// Types of functions: methods by how many words they answer, then the three brought in, then what JavaScript calls.
const T_NATIVE = 3;
const T_ABOUT = 4;
const T_REM = 5;
const T_RUN = 6;
const SIX = [6, I32, I32, I32, I32, I32, I32];
const TYPES = [
  7,
  0x60,
  ...SIX,
  1,
  I32,
  0x60,
  ...SIX,
  2,
  I32,
  I32,
  0x60,
  ...SIX,
  2,
  I32,
  I64,
  0x60,
  2,
  I64,
  I32,
  1,
  I32,
  0x60,
  4,
  I64,
  I32,
  I32,
  I32,
  1,
  I32,
  0x60,
  2,
  F64,
  F64,
  1,
  F64,
  0x60,
  2,
  I32,
  I32,
  1,
  I32,
];

const leb = (o: number[], n: number) => {
  n >>>= 0;
  while (n > 127) {
    o.push((n & 127) | 128);
    n >>>= 7;
  }
  o.push(n);
};
const sleb = (o: number[], n: number) => {
  n |= 0;
  for (;;) {
    const b = n & 127;
    n >>= 7;
    if ((n === 0 && !(b & 64)) || (n === -1 && b & 64)) {
      o.push(b);
      return;
    }
    o.push(b | 128);
  }
};
const slebBig = (o: number[], n: bigint) => {
  for (;;) {
    const b = Number(n & 127n);
    n >>= 7n;
    if ((n === 0n && !(b & 64)) || (n === -1n && b & 64)) {
      o.push(b);
      return;
    }
    o.push(b | 128);
  }
};
const section = (o: number[], id: number, body: number[]) => {
  o.push(id);
  leb(o, body.length);
  append(o, body);
};
const append = (o: number[], more: number[]) => {
  for (let i = 0; i < more.length; i++) o.push(more[i]!);
};
const text = (s: string) => [s.length, ...new TextEncoder().encode(s)];

/** A piece of a method that is to become a function: from address `at` in the method with record `mp`. */
interface Piece {
  at: number;
  mp: number;
  /** Whether that is the method's beginning; otherwise it is the head of a loop. */
  entry: boolean;
  worth: boolean;
}
/** Runs translated code: (fp, left) -> left. */
type Run = (fp: number, left: number) => number;
const isRun = (x: unknown): x is Run => typeof x === 'function';
/** A piece that has become a function. */
interface Made {
  run: Run;
  locals: number;
  /** Where a method is in the table. */
  place: number;
  /** Whether the interpreter uses it too. */
  door: boolean;
  worth: boolean;
}
/** An instruction. */
interface Code {
  pc: number;
  op: number;
  a: number;
  b: number;
  c: number;
  im: number;
  /** Where it may jump to. */
  to: number[];
  /** Of an LSWITCH: the number that goes with each of `to` but the last. */
  keys: number[];
  /** How many words a call takes and answers. */
  args: number;
  ret: number;
  /** The key it reads or writes, or -1; whether its value is there already, and whether a check need not be done. See `learn`. */
  v: number;
  have: boolean;
  sure: boolean;
}
/** A value that is remembered, see `know`. */
interface Value {
  /** 0 for a word of the frame, or STATIC to INDEX. */
  t: number;
  base: number;
  off: number;
  /** The local it is in, once it has one. */
  local: number;
  /** The words of the frame it depends on, and the fields and static variables. */
  words: number[];
  places: number[];
}
interface Known {
  same: Int32Array;
  have: Set<number>;
  sure: Set<number>;
}
/** What a loop changes, and the values read ahead of it. */
interface Loop {
  words: Set<number>;
  places: Set<number>;
  calls: boolean;
  lifted: Set<number>;
  live: Uint32Array;
}
/** Instructions that run one after the other. What the later steps find out about them is empty until then. */
interface Block {
  pc: number;
  code: Code[];
  to: number[];
  rank: number;
  dom: Block | null;
  kids: Block[];
  joins: number;
  loop: boolean;
  from: Block[];
  use: Uint32Array;
  def: Uint32Array;
  live: Uint32Array;
  loops: Loop[];
  lifts: Loop | null;
  known: Known | null;
  stale: boolean;
  left: Set<number> | null;
  kind: Uint8Array | null;
  dirty: Uint8Array | null;
}
/** A word of the frame and how it is held. */
type Held = [r: number, kind: number];
/** What a step finds that relies on an earlier one. */
const given = <T>(x: T | null | undefined): T => {
  if (x === null || x === undefined) throw new Error('nothing there yet');
  return x;
};

const none: number[] = [];
const noWords = new Uint32Array(0);
/** Calls `use` and `def` with every word an instruction reads and writes. */
const words = (q: Code, use: (r: number) => void, def: (r: number) => void) => {
  const { op, a, b, c } = q;
  if (
    op === MOV ||
    op === NEG ||
    op === FNEG ||
    (op >= ADDI && op <= USHRI) ||
    op === I2F ||
    op === F2I ||
    (op >= I2B && op <= I2S) ||
    op === LEN ||
    op === GET ||
    op === L2I
  ) {
    use(b);
    def(a);
  } else if (op === MOV2 || op === LNEG || op === DNEG || op === L2D || op === D2L) {
    use(b);
    use(b + 1);
    def(a);
    def(a + 1);
  } else if (op === CONST || op === GETS) def(a);
  else if (
    (op >= ADD && op <= USHR) ||
    (op >= FADD && op <= FREM) ||
    op === FCMPL ||
    op === FCMPG ||
    (op >= LD8 && op <= LD32)
  ) {
    use(b);
    use(c);
    def(a);
  } else if ((op >= LADD && op <= LXOR) || (op >= DADD && op <= DREM)) {
    use(b);
    use(b + 1);
    use(c);
    use(c + 1);
    def(a);
    def(a + 1);
  } else if (op >= LSHL && op <= LUSHR) {
    use(b);
    use(b + 1);
    use(c);
    def(a);
    def(a + 1);
  } else if (op === I2L || op === I2D || op === F2L || op === F2D || op === GET2) {
    use(b);
    def(a);
    def(a + 1);
  } else if (op === L2F || op === D2I || op === D2F) {
    use(b);
    use(b + 1);
    def(a);
  } else if (op === LCMP || op === DCMPL || op === DCMPG) {
    use(b);
    use(b + 1);
    use(c);
    use(c + 1);
    def(a);
  } else if (op >= JEQ && op <= JLE) {
    use(a);
    use(b);
  } else if (
    (op >= JEQI && op <= JLEI) ||
    op === PUTS ||
    op === RET1 ||
    op === CAST ||
    op === THROW ||
    op === ENTER ||
    op === LEAVE ||
    op === TSWITCH ||
    op === LSWITCH ||
    op === RSUB
  )
    use(a);
  else if (op === LD64) {
    use(b);
    use(c);
    def(a);
    def(a + 1);
  } else if ((op >= ST8 && op <= ST32) || op === STA) {
    use(a);
    use(b);
    use(c);
  } else if (op === ST64) {
    use(a);
    use(a + 1);
    use(b);
    use(c);
  } else if (op === PUT) {
    use(a);
    use(b);
  } else if (op === PUT2) {
    use(a);
    use(a + 1);
    use(b);
  } else if (op === GETS2) {
    def(a);
    def(a + 1);
  } else if (op === PUTS2 || op === RET2) {
    use(a);
    use(a + 1);
  } else if (op === NEWA || op === INST) {
    use(a);
    def(a);
  } else if (op === NEW || op === JSUB) def(a);
  else if (op === MULTI) {
    for (let i = 0; i < b; i++) use(a + i);
    use(c);
  } else if (op >= CALL && op <= CALLI) {
    for (let i = 0; i < q.args; i++) use(a + i);
    for (let i = 0; i < q.ret; i++) def(a + i);
  } else if (op === NATIVE) for (let i = 0; i < q.args; i++) use(i);
  else if (op === RET) for (let i = 0; i < q.ret; i++) use(i);
};
/** Whether an instruction may leave for the interpreter with an exception or before one. */
const leaves = (op: number) =>
  op === DIV ||
  op === REM ||
  op === LDIV ||
  op === LREM ||
  (op >= LD8 && op <= PUT2) ||
  (op >= CALL && op <= CALLI) ||
  (op >= NATIVE && op <= LEAVE) ||
  op === INIT ||
  op === BAD ||
  op === RSUB;
const ends = (op: number) =>
  (op >= JEQ && op <= JBACK) ||
  (op >= RET && op <= RET2) ||
  op === MULTI ||
  op === THROW ||
  (op >= TSWITCH && op <= LSWITCH) ||
  (op >= BAD && op <= HOT);

export class Jit {
  readonly x: Abi;
  readonly h: bigint;
  private table = new WebAssembly.Table({ initial: 256, element: 'anyfunc' });
  private used = 3;
  // By the address of the code. Null is what cannot be translated.
  private loops = new Map<number, Made | null>();
  private methods = new Map<number, Made | null>();
  /** Functions made, pieces that could not be translated, bytes of WebAssembly, and milliseconds it took. */
  count = 0;
  failed = 0;
  bytes = 0;
  spent = 0;
  private buf: ArrayBuffer | null = null;
  /** Where guest memory begins in the module's, or -1; and guest memory as words. */
  base = -1;
  u: Uint32Array = noWords;
  private imports: WebAssembly.Imports;
  /** Why something could not be translated, and the module made last: to look at when something is wrong. */
  error: unknown = null;
  last: Uint8Array | null = null;
  /** `x` is the core's exports, `h` the machine; `keen` translates all there is, not only what runs often. */
  constructor(x: Abi, h: bigint, keen = false) {
    this.x = x;
    this.h = h;
    this.look();
    this.imports = { j: { m: x.memory, t: this.table, n: x.jm_native, a: x.jm_about, r: x.jm_rem } };
    // The first places in the table, one for each type of method, find, and if need be translate,
    // the method whose record is at R_A.
    for (let ret = 0; ret < 3; ret++) {
      const nothing = ret === 0 ? 0 : ret === 1 ? [0, 0] : [0, 0n];
      this.table.set(
        ret,
        wrap(ret, (fp: number, left: number, ...args: number[]) => {
          this.look();
          const mp = this.u[R_A >> 2]!;
          const f = this.method(mp, false);
          const at = fp >> 2;
          const n = Math.min(this.u[(mp + M_SHAPE) >> 2]! & 0xff, WORDS);
          for (let i = 0; i < n; i++) this.u[at + i] = args[i]!;
          if (!f) {
            this.u[R_PC >> 2] = this.code(mp);
            this.u[R_FP >> 2] = fp;
            this.u[R_LEFT >> 2] = left;
            return nothing;
          }
          left = f.run(fp, left);
          this.look();
          return !left
            ? nothing
            : ret === 0
              ? left
              : [
                  left,
                  ret === 1
                    ? this.u[at]! | 0
                    : BigInt.asIntN(64, BigInt(this.u[at]!) | (BigInt(this.u[at + 1]!) << 32n)),
                ];
        }),
      );
    }
    x.jm_set(h, 4, keen ? 2 : 1);
  }
  /** Finds guest memory within the module's, again whenever that has moved. */
  private look() {
    const buf = this.x.memory.buffer;
    if (this.buf === buf) return;
    this.buf = buf;
    if (this.base < 0) {
      const all = new Uint32Array(buf);
      const end = all.length - (0x4000000 >> 2);
      const mark = [0x4a49547e, 0x13579bdf] as const;
      const seen: number[] = [];
      const put = (v: number) => this.x.jm_set(this.h, 5, v);
      put(mark[0]);
      for (let i = 0; i <= end; i += 2) if (all[i + (R_LEFT >> 2)] === mark[0]) seen.push(i);
      put(mark[1]);
      // The module's own stack, which lies below, may still hold a copy.
      this.base = (seen.filter((i) => all[i + (R_LEFT >> 2)] === mark[1]).pop() ?? -1) * 4;
      if (!(this.base >= 0)) throw new Error('guest memory not found');
    }
    this.u = new Uint32Array(buf, this.base, 0x4000000 >> 2);
  }
  /** Runs what the core handed over, and the core after it. */
  go(): number {
    this.look();
    const u = this.u;
    const at = u[R_A >> 2]!;
    const b = u[R_B >> 2]!;
    let f: Made | null | undefined;
    if (b > 1) this.method(b, true); // called often: the interpreter comes back with the call itself
    else if (b) f = this.methods.get(at) ?? this.method(this.x.jm_about(this.h, 1, at, 0) >>> 0, true);
    else {
      f = this.loops.get(at);
      if (f === undefined) f = this.loop(at);
    }
    if (f) {
      const fp = this.u[R_FP >> 2]!;
      this.u[R_DEEP >> 2] = Math.min(this.u[R_LIMIT >> 2]!, fp + 0x4000);
      // Where the method returns to. Its result may be written over that.
      const link = (fp + f.locals) >> 2;
      const back = this.u[link]!;
      const up = this.u[link + 1]!;
      const left = f.run(fp, this.u[R_LEFT >> 2]!);
      this.look();
      if (left) {
        this.u[R_PC >> 2] = back;
        this.u[R_FP >> 2] = up;
        this.u[R_LEFT >> 2] = left;
      }
    }
    return this.x.jm_go(this.h);
  }
  op(at: number): number {
    return this.u[at >> 2]! & 0xffff;
  }
  /** Where the code of a method really starts; 0 when the core has not got it ready. */
  code(mp: number): number {
    const at = this.u[(mp + M_CODE) >> 2]!;
    return at && this.op(at) === HOT ? this.u[(at >> 2) + 1]! : at;
  }

  /** The method with record `mp` as a function, or null. `door`: have the interpreter use it too. */
  private method(mp: number, door: boolean): Made | null {
    const at = this.code(mp);
    if (!at) return null;
    let f = this.methods.get(at);
    if (f === undefined) {
      this.build([{ at, mp, entry: true, worth: false }]);
      f = this.methods.get(at) ?? null;
    }
    if (f && !this.u[(mp + M_HOT) >> 2]) this.u[(mp + M_HOT) >> 2] = f.place;
    // Going in and out costs as much as some tens of instructions do, so a short method had better be worth it.
    if (f && door && !f.door && f.worth) {
      f.door = true;
      this.x.jm_hook(this.h, at, mp);
      this.look();
    }
    return f;
  }
  private loop(at: number): Made | null {
    const mp = this.x.jm_about(this.h, 1, at, 0) >>> 0;
    if (!mp) {
      this.loops.set(at, null);
      return null;
    }
    this.build([{ at, mp, entry: false, worth: false }]);
    const f = this.loops.get(at) ?? null;
    if (f) {
      this.x.jm_hook(this.h, at, 0);
      this.look();
    }
    return f;
  }

  /** Compiles `list`, and methods it calls, into one module. What cannot be compiled stays with the interpreter. */
  private build(list: Piece[]) {
    try {
      this.compile(list);
    } catch (e) {
      this.failed++;
      this.error = e;
      for (const f of list) (f.entry ? this.methods : this.loops).set(f.at, null);
    }
  }
  private compile(list: Piece[]) {
    const t0 = performance.now();
    const bodies: number[][] = [];
    let size = 0;
    const join = (mp: number) => {
      // the index of the method's function in this module, or -1
      let i = list.findIndex((f) => f.mp === mp && f.entry);
      if (i < 0 && list.length < BATCH && size < FULL && !this.u[(mp + M_HOT) >> 2]) {
        const at = this.code(mp);
        if (at && this.methods.get(at) === undefined) i = list.push({ at, mp, entry: true, worth: false }) - 1;
      }
      return i < 0 ? -1 : i + IMPORTS;
    };
    for (let i = 0; i < list.length; i++) {
      const piece = list[i]!;
      const f = new Func(this, piece, join);
      bodies.push(f.make());
      size += f.size;
      piece.worth = f.size > 24 || f.calls;
    }
    const o = [0, 97, 115, 109, 1, 0, 0, 0];
    const n = list.length;
    // Methods get a second function, for JavaScript, which takes arguments from the frame and puts the result there.
    const doors = list.map((f, i) => (f.entry ? i : -1)).filter((i) => i >= 0);
    const ret = (f: Piece) => (f.entry ? (this.u[(f.mp + M_SHAPE) >> 2]! >> 8) & 3 : 0);
    section(o, 1, TYPES);
    const j = text('j');
    section(o, 2, [
      5,
      ...j,
      ...text('n'),
      0,
      T_NATIVE,
      ...j,
      ...text('a'),
      0,
      T_ABOUT,
      ...j,
      ...text('r'),
      0,
      T_REM,
      ...j,
      ...text('m'),
      2,
      0,
      1,
      ...j,
      ...text('t'),
      1,
      0x70,
      0,
      1,
    ]);
    const b: number[] = [];
    const m = n + doors.length;
    leb(b, m);
    for (const f of list) b.push(ret(f));
    b.push(...doors.map(() => T_RUN));
    section(o, 3, b);
    b.length = 0;
    leb(b, m);
    for (let i = 0; i < m; i++) {
      b.push(...text(String(i)), 0);
      leb(b, i + IMPORTS);
    }
    section(o, 7, b);
    for (const i of doors) {
      const f = list[i]!;
      bodies.push(this.door(i + IMPORTS, Math.min(this.u[(f.mp + M_SHAPE) >> 2]! & 0xff, WORDS), ret(f)));
    }
    b.length = 0;
    leb(b, m);
    for (const x of bodies) {
      leb(b, x.length);
      append(b, x);
    }
    section(o, 10, b);
    const bin = Uint8Array.from(o);
    this.last = bin;
    const x = new WebAssembly.Instance(new WebAssembly.Module(bin), this.imports).exports;
    list.forEach((f, i) => {
      const door = doors.indexOf(i);
      const run = door < 0 ? x[i] : x[n + door];
      if (!isRun(run)) throw new Error('no function came out');
      const r: Made = {
        run,
        locals: this.u[(f.mp + M_LOCALS) >> 2]!,
        place: 0,
        door: false,
        worth: f.worth,
      };
      if (f.entry) {
        r.place = this.used++;
        if (r.place >= this.table.length) this.table.grow(this.table.length);
        this.table.set(r.place, x[i]);
        this.u[(f.mp + M_HOT) >> 2] = r.place;
        this.methods.set(f.at, r);
      } else this.loops.set(f.at, r);
    });
    this.count += n;
    this.bytes += bin.length;
    this.spent += performance.now() - t0;
  }
  /** (fp, left) -> left for method `f`: `n` words of arguments and `ret` of the result go through the frame. */
  private door(f: number, n: number, ret: number): number[] {
    const o = ret ? [1, 1, ret === 1 ? I32 : I64] : [0];
    const at = (offset: number) => {
      o.push(2);
      leb(o, this.base + offset);
    };
    o.push(GETL, 0, GETL, 1);
    for (let i = 0; i < WORDS; i++)
      if (i < n) {
        o.push(GETL, 0, LOADI);
        at(i * 4);
      } else o.push(KI, 0);
    o.push(CALLF);
    leb(o, f);
    if (ret) {
      o.push(SETL, 2, TEE, 1, IF, 0x40, GETL, 0, GETL, 2, ret === 1 ? STOREI : STOREL);
      at(0);
      o.push(END, GETL, 1);
    }
    o.push(END);
    return o;
  }
}

/** A JavaScript function as a method answering `ret` words, which a table can hold. */
function wrap(ret: number, f: (...args: number[]) => number | (number | bigint)[]) {
  const o = [0, 97, 115, 109, 1, 0, 0, 0];
  section(o, 1, TYPES);
  section(o, 2, [1, 1, 106, 1, 102, 0, ret]);
  section(o, 7, [1, 1, 102, 0, 0]);
  return new WebAssembly.Instance(new WebAssembly.Module(Uint8Array.from(o)), { j: { f } }).exports.f;
}

/** One function: the part of a method that can be reached from an address in it. */
const Func = class {
  private readonly jit: Jit;
  private readonly u: Uint32Array;
  private readonly base: number;
  private readonly at: number;
  private readonly entry: boolean;
  /** Answers the number of a method's function in the same module, or -1. */
  private readonly join: (mp: number) => number;
  private readonly locals: number;
  private readonly frame: number;
  private readonly args: number;
  private readonly ret: number;
  private readonly catches: boolean;
  /** How many words of the frame are looked at. */
  private readonly width: number;
  /** Whether it calls methods, and how many instructions it has. */
  calls = false;
  size = 0;
  /** The blocks one can go to from here, by how far out they are; a way of a switch has a number, and null is nothing to go to. */
  private labels: (Block | number | null)[] = [];
  private blocks = new Map<number, Block>();
  private all: Block[] = [];
  /** How many numbers of 32 bits it takes to have one bit for each word, and all of these bits. */
  private words = 0;
  private full = noWords;
  // For `know`: the keys by name, what they stand for, and whether there is another turn.
  private names = new Map<number, number>();
  private keys: Value[] = [];
  private based = new Uint8Array(0);
  private more = false;
  private enough = false;
  /** Whether the code is only gone through to see how words are held (`meet`), and not written. */
  private dry = false;
  private out: number[] = [];
  // How each word is held at present, and whether the frame has an older value.
  private kind = new Uint8Array(0);
  private dirty = new Uint8Array(0);
  /** What is needed when the present instruction leaves; undefined for one that does not. */
  private live: Uint32Array | undefined = undefined;
  // For `write`: the types of the locals after the parameters, the locals of the frame's words, and the ways out.
  private types: number[] = [];
  private held = new Map<number, number>();
  private exits = new Map<string, { list: Held[]; plain: boolean; n: number }>();
  constructor(jit: Jit, f: Piece, join: (mp: number) => number) {
    this.jit = jit;
    this.u = jit.u;
    this.base = jit.base;
    this.at = f.at;
    this.entry = f.entry;
    this.join = join;
    const u = this.u;
    const mp = f.mp >> 2;
    this.locals = u[mp + (M_LOCALS >> 2)]! >> 2; // locals of the method, ahead of the return address
    this.frame = u[mp + (M_FRAME >> 2)]!;
    this.args = u[mp + (M_SHAPE >> 2)]! & 0xff;
    this.ret = (u[mp + (M_SHAPE >> 2)]! >> 8) & 3;
    this.catches = (u[mp + (M_SHAPE >> 2)]! & 0x10000) !== 0;
    this.width = (this.frame >> 2) + 2;
  }
  make(): number[] {
    this.read();
    this.order();
    this.lives();
    this.know();
    this.meet();
    return this.write();
  }

  // Reading: from register code to blocks.

  /** The instruction at `pc`. */
  private fetch(pc: number): Code {
    const u = this.u;
    const w = u[pc >> 2]!;
    const im = u[(pc >> 2) + 1]!;
    const op = w & 0xffff;
    const q: Code = {
      pc,
      op,
      a: w >>> 16,
      b: im & 0xffff,
      c: im >>> 16,
      im,
      to: none,
      keys: none,
      args: 0,
      ret: 0,
      v: -1,
      have: false,
      sure: false,
    };
    if (op >= JEQ && op <= JLEI) q.to = [pc + 8 + ((im >> 16) << 3), pc + 8];
    else if (op === JMP || op === JSUB) q.to = [im];
    else if (op === JBACK) q.to = [this.jit.op(im) === HOT ? u[(im >> 2) + 1]! : im];
    else if (op === TSWITCH) {
      const n = u[(im >> 2) + 1]!;
      if (n <= 1024) q.to = [...u.subarray((im >> 2) + 3, (im >> 2) + 3 + n), u[(im >> 2) + 2]!];
    } else if (op === LSWITCH) {
      const n = u[im >> 2]!;
      if (n <= 1024) {
        q.keys = [];
        q.to = [];
        for (let i = 0; i < n; i++) {
          q.keys.push(u[(im >> 2) + 2 + i * 2]! | 0);
          q.to.push(u[(im >> 2) + 3 + i * 2]!);
        }
        q.to.push(u[(im >> 2) + 1]!);
      }
    } else if (op >= CALL && op <= CALLI) {
      const shape =
        op === CALLV ? q.c : op === CALLI ? this.jit.x.jm_about(this.jit.h, 0, im, 0) : u[(im + M_SHAPE) >> 2]!;
      q.args = shape & 0xff;
      q.ret = (shape >> 8) & 3;
    } else if (op === NATIVE) q.args = this.args;
    else if (op === RET) q.ret = this.ret;
    return q;
  }
  private read() {
    const code = new Map<number, Code>();
    const heads = new Set([this.at]);
    const work = [this.at];
    for (let next = work.pop(); next !== undefined; next = work.pop()) {
      let pc = next;
      while (!code.has(pc) && code.size < MOST) {
        const q = this.fetch(pc);
        code.set(pc, q);
        if (ends(q.op)) {
          for (const t of q.to)
            if (!heads.has(t)) {
              heads.add(t);
              work.push(t);
            }
          break;
        }
        pc += 8;
      }
    }
    this.size = code.size;
    for (const h of heads) {
      if (!code.has(h)) continue;
      const code1: Code[] = [];
      let to = none;
      for (let pc = h; ; pc += 8) {
        const q = code.get(pc);
        if (!q || (pc !== h && heads.has(pc))) {
          to = [pc];
          break;
        }
        code1.push(q);
        if (ends(q.op)) {
          to = q.to;
          break;
        }
      }
      this.blocks.set(h, {
        pc: h,
        code: code1,
        to,
        rank: -1,
        dom: null,
        kids: [],
        joins: 0,
        loop: false,
        from: [],
        use: noWords,
        def: noWords,
        live: noWords,
        loops: [],
        lifts: null,
        known: null,
        stale: false,
        left: null,
        kind: null,
        dirty: null,
      });
    }
  }

  // Ordering: reverse postorder, dominators, and which blocks head a loop or join paths.

  private order() {
    const all: Block[] = [];
    const done = new Set<number>();
    const stack: [Block, number][] = [[given(this.blocks.get(this.at)), 0]];
    done.add(this.at);
    while (stack.length) {
      const top = stack[stack.length - 1]!;
      const [b, i] = top;
      if (i < b.to.length) {
        top[1]++;
        const t = this.blocks.get(b.to[i]!);
        if (t && !done.has(t.pc)) {
          done.add(t.pc);
          stack.push([t, 0]);
        }
      } else {
        all.push(b);
        stack.pop();
      }
    }
    all.reverse();
    all.forEach((b, i) => {
      b.rank = i;
    });
    for (const b of all) for (const t of b.to) this.blocks.get(t)?.from.push(b);
    const first = all[0]!;
    first.dom = first;
    for (let again = true; again;) {
      again = false;
      for (const b of all) {
        if (b === first) continue;
        let d: Block | null = null;
        for (let p of b.from) {
          if (!p.dom) continue;
          if (!d) {
            d = p;
            continue;
          }
          while (d !== p)
            if (d.rank > p.rank) d = given(d.dom);
            else p = given(p.dom);
        }
        if (d !== b.dom) {
          b.dom = d;
          again = true;
        }
      }
    }
    for (const b of all) {
      if (b !== first) given(b.dom).kids.push(b);
      for (const t of b.to) {
        const s = this.blocks.get(t);
        if (!s) continue;
        const way = this.way(b, s);
        if (way > 0) s.joins++;
        else if (way < 0) s.loop = true;
      }
    }
    this.all = all;
  }
  /** 1 for a way on, -1 for one back to the head of a loop, 0 for a way into the middle of a loop, which WebAssembly cannot express. */
  private way(b: Block, t: Block): number {
    if (t.rank > b.rank) return 1;
    while (b.rank > t.rank) b = given(b.dom);
    return b === t ? -1 : 0;
  }

  // Which words are needed later.

  private lives() {
    const n = (this.words = (this.width + 31) >> 5);
    this.full = new Uint32Array(n).fill(~0);
    for (const b of this.all) {
      b.use = new Uint32Array(n);
      b.def = new Uint32Array(n);
      b.live = new Uint32Array(n);
      for (let i = b.code.length - 1; i >= 0; i--) this.before(b.code[i]!, b.use, b.def);
    }
    for (let again = true; again;) {
      again = false;
      for (let i = this.all.length - 1; i >= 0; i--) {
        const b = this.all[i]!;
        const out = this.after(b);
        for (let k = 0; k < n; k++) {
          const v = b.use[k]! | (out[k]! & ~b.def[k]!);
          if (v !== (b.live[k]! | 0)) {
            b.live[k] = v;
            again = true;
          }
        }
      }
    }
  }
  /** What is needed after a block. */
  private after(b: Block): Uint32Array {
    const out = new Uint32Array(this.words);
    const last = b.code[b.code.length - 1]!.op;
    // The interpreter goes on from there, where nobody has looked. What an exception needs is seen to in `before`.
    if (!b.to.length && !(last >= RET && last <= RET2) && last !== THROW && last !== BAD) return this.full.slice();
    for (const t of b.to) {
      const s = this.blocks.get(t)?.live ?? this.full;
      for (let k = 0; k < out.length; k++) out[k]! |= s[k]!;
    }
    return out;
  }
  /** Turns what is needed after an instruction, in `live`, into what is needed before it. */
  private before(q: Code, live: Uint32Array, def?: Uint32Array) {
    words(
      q,
      () => {},
      (r) => {
        live[r >> 5]! &= ~(1 << (r & 31));
        if (def) def[r >> 5]! |= 1 << (r & 31);
      },
    );
    words(
      q,
      (r) => {
        live[r >> 5]! |= 1 << (r & 31);
      },
      () => {},
    );
    // A handler may read any local.
    if (this.catches && leaves(q.op)) for (let r = 0; r < this.locals; r++) live[r >> 5]! |= 1 << (r & 31);
  }

  // What is known already: which objects are not null, how long arrays are, which indices were found
  // good, and what fields and static variables hold that were read or written before. A browser
  // finds none of that by itself, as to it all of this is one big memory. Between two calls
  // nobody else changes it: threads take turns, and only where a function leaves.
  //
  // A value goes by where it comes from, its key: 0 to `width` - 1 are the frame's words, others
  // are made by `key`. A state is what each word is a copy of (`same`), which keys have their value
  // in a local (`have`) and which are not null (`sure`).

  /** `t` is one of STATIC to INDEX; `base` the key of the object; `off` the offset, the address or the index's key. */
  private key(t: number, base: number, off: number): number {
    const name = (base * 0x4000000 + off) * 8 + t;
    let i = this.names.get(name);
    if (i === undefined) {
      const inner = t < FIELD ? null : this.keys[base]!;
      const other = t === INDEX ? this.keys[off]! : null;
      this.names.set(name, (i = this.keys.length));
      if (inner) for (const r of inner.words) this.based[r] = 1;
      if (other) for (const r of other.words) this.based[r] = 1;
      this.keys.push({
        t,
        base,
        off,
        local: 0,
        words: !inner ? none : other ? [...inner.words, ...other.words] : inner.words,
        places: [
          ...(inner?.places ?? none),
          ...(other?.places ?? none),
          ...(t < FIELD ? [off] : t < LENGTH ? [-1 - off] : none),
        ],
      });
    }
    return i;
  }
  /** Forgets all keys for which `gone` holds. */
  private forget(s: Known, gone: (k: Value) => boolean) {
    if (s.have.size) for (const i of s.have) if (gone(this.keys[i]!)) s.have.delete(i);
    for (const i of s.sure) if (gone(this.keys[i]!)) s.sure.delete(i);
    for (let r = 0; r < this.width; r++) if (s.same[r] !== r && gone(this.keys[s.same[r]!]!)) s.same[r] = r;
  }
  /** Word `r` gets a new value, that of key `now` if there is one. */
  private wrote(s: Known, r: number, now = -1) {
    if (now === s.same[r]) return;
    if (this.based[r]) this.forget(s, (k) => k.words.includes(r));
    if (now >= 0 && now < this.width) this.based[now] = 1;
    s.same[r] = now >= 0 && (now < this.width ? !this.keys[now]!.words.includes(r) : s.have.has(now)) ? now : r;
  }
  /** Follows `q`, noting in it what need not be done: `sure` a check, `have` a read. `v` is the key it reads or writes. */
  private learn(q: Code, s: Known, b: Block) {
    const { op, a, im } = q;
    const { same, have, sure } = s;
    const read = (v: number) => {
      q.v = v;
      q.have = have.has(v);
      if (!q.have) {
        this.lift(v, b);
        have.add(v);
      }
    };
    const firm = (k: number) => {
      sure.add(k);
      if (k < this.width) this.based[k] = 1;
    };
    const solid = (r: number) => {
      q.sure = sure.has(same[r]!);
      if (!q.sure) firm(same[r]!);
    };
    if (op === MOV) this.wrote(s, a, same[q.b]);
    else if (op === GETS || op === GETS2) {
      read(this.key(op === GETS ? STATIC : STATIC2, 0, im));
      this.wrote(s, a, op === GETS ? q.v : -1);
      if (op === GETS2) this.wrote(s, a + 1);
    } else if (op === GET || op === GET2) {
      solid(q.b);
      read(this.key(op === GET ? FIELD : FIELD2, same[q.b]!, q.c));
      this.wrote(s, a, op === GET ? q.v : -1);
      if (op === GET2) this.wrote(s, a + 1);
    } else if (op === LEN) {
      solid(q.b);
      read(this.key(LENGTH, same[q.b]!, 0));
      this.wrote(s, a, q.v);
    } else if (op === PUTS || op === PUTS2) {
      q.v = this.key(op === PUTS ? STATIC : STATIC2, 0, im);
      this.forget(s, (k) => k.places.includes(im));
      have.add(q.v);
    } else if (op === PUT || op === PUT2) {
      solid(q.b);
      const at = -1 - q.c;
      const base = same[q.b]!;
      q.v = this.keys[base]!.places.includes(at) ? -1 : this.key(op === PUT ? FIELD : FIELD2, base, q.c);
      this.forget(s, (k) => k.places.includes(at));
      if (q.v >= 0) have.add(q.v);
    } else if (op >= LD8 && op <= STA) {
      const array = same[q.b]!;
      const index = this.key(INDEX, array, same[q.c]!);
      q.sure = have.has(index);
      have.add(index);
      firm(array);
      if (!q.sure) read(this.key(LENGTH, array, 0));
      if (op <= LD64) {
        this.wrote(s, a);
        if (op === LD64) this.wrote(s, a + 1);
      }
    } else if (op >= CALL && op <= CALLI) {
      if (op !== CALL) solid(a);
      // The called method's frame begins there.
      this.forget(s, (k) => k.places.length > 0 || k.words.some((r) => r >= a));
      for (let r = a; r < this.width; r++) same[r] = r;
    } else if (op === NATIVE) {
      have.clear();
      sure.clear();
      for (let r = 0; r < this.width; r++) same[r] = r;
    } else {
      words(
        q,
        () => {},
        (r) => this.wrote(s, r),
      );
      if (op === NEW || op === NEWA) firm(a);
    }
  }
  /** `v` is read in block `b`: if a loop around it leaves it as it is, it is read ahead of that loop. */
  private lift(v: number, b: Block) {
    if (this.enough) return;
    const k = this.keys[v]!;
    for (const l of b.loops) {
      // A word that the loop only has a copy of may be dead by then, and is not kept up to date any more.
      if (
        l.lifted.size >= LIFTS ||
        k.words.some((r) => l.words.has(r) || !((l.live[r >> 5]! >> (r & 31)) & 1)) ||
        (k.places.length && (l.calls || k.places.some((p) => l.places.has(p))))
      )
        continue;
      const add = (i: number) => {
        const x = this.keys[i]!;
        if (x.t && !l.lifted.has(i)) {
          if (x.t >= FIELD) add(x.base);
          l.lifted.add(i);
          this.more = true;
        }
      };
      add(v);
      return;
    }
  }
  private know() {
    // `based` tells of which words there are copies or keys at all.
    this.based = new Uint8Array(this.width);
    for (let r = 0; r < this.width; r++) this.keys.push({ t: 0, base: r, off: 0, local: 0, words: [r], places: none });
    // What each loop changes, the outer loops first.
    for (const h of this.all)
      if (h.loop) {
        const l: Loop = (h.lifts = {
          words: new Set(),
          places: new Set(),
          calls: false,
          lifted: new Set(),
          live: h.live,
        });
        const body = new Set([h]);
        const work = h.from.filter((b) => this.way(b, h) < 0);
        for (let b = work.pop(); b; b = work.pop())
          if (!body.has(b)) {
            body.add(b);
            work.push(...b.from);
          }
        for (const b of body) {
          b.loops.push(l);
          for (const q of b.code) {
            words(
              q,
              () => {},
              (r) => l.words.add(r),
            );
            if (q.op === PUTS || q.op === PUTS2) l.places.add(q.im);
            else if (q.op === PUT || q.op === PUT2) l.places.add(-1 - q.c);
            else if (q.op >= CALL && q.op <= CALLI) {
              l.calls = true;
              for (let r = q.a; r < this.width; r++) l.words.add(r);
            } else if (q.op === NATIVE) l.calls = true;
          }
        }
      }
    // Reading something ahead of a loop makes it known inside, which may show more of the kind.
    for (let turn = 0; ; turn++) {
      this.more = false;
      for (const b of this.all) {
        b.known = null;
        b.stale = false;
      }
      const same = new Int32Array(this.width);
      for (let r = 0; r < this.width; r++) same[r] = r;
      this.learned(this.all[0]!, { same, have: new Set(), sure: new Set() }, 1);
      for (let again = true; again;) {
        again = false;
        for (const b of this.all) {
          if (!b.stale) continue;
          b.stale = false;
          const known = given(b.known);
          const s = { same: known.same.slice(), have: new Set(known.have), sure: new Set(known.sure) };
          for (const q of b.code) this.learn(q, s, b);
          b.left = s.have;
          for (const pc of b.to) {
            const t = this.blocks.get(pc);
            const way = t ? this.way(b, t) : 0;
            if (t && way && this.learned(t, s, way)) again = true;
          }
        }
      }
      if (!this.more) break;
      this.enough = turn > 3;
    }
  }
  /** Block `t` can be reached with `s` known: it can rely on no more than that. Answers whether that is news. */
  private learned(t: Block, s: Known, way: number): boolean {
    const extra = t.lifts && way > 0 ? t.lifts.lifted : null;
    const k = t.known;
    if (!k) {
      t.stale = true;
      const have = new Set(s.have);
      t.known = { same: s.same.slice(), have, sure: new Set(s.sure) };
      if (extra) for (const i of extra) have.add(i);
      return true;
    }
    let news = false;
    for (let r = 0; r < this.width; r++)
      if (k.same[r] !== s.same[r] && k.same[r] !== r) {
        k.same[r] = r;
        news = true;
      }
    for (const i of k.have)
      if (!s.have.has(i) && !extra?.has(i)) {
        k.have.delete(i);
        news = true;
      }
    for (const i of k.sure)
      if (!s.sure.has(i)) {
        k.sure.delete(i);
        news = true;
      }
    if (news) t.stale = true;
    return news;
  }

  // How each word is held where a block starts, found by going through the code until nothing changes.

  private meet() {
    for (const b of this.all) {
      b.kind = b.dirty = null;
      b.stale = false;
    }
    const top = this.all[0]!;
    top.stale = true;
    [top.kind, top.dirty] = this.first();
    this.dry = true;
    for (let again = true, turn = 0; again; turn++) {
      again = false;
      for (const b of this.all) {
        if (!b.stale) continue;
        b.stale = false;
        this.out = [];
        this.start(b);
        for (const q of b.code) {
          this.out.length = 0;
          this.one(q);
          if ((q.op >= JEQ && q.op <= JLEI) || q.op === TSWITCH || q.op === LSWITCH) {
            this.int(q.a);
            if (q.op <= JLE) this.int(q.b);
          }
        }
        for (const t of b.to) {
          const s = this.blocks.get(t);
          if (!s) continue;
          if (this.join1(s, turn > 20)) again = s.stale = true;
        }
      }
    }
    this.dry = false;
  }
  /** How words are held when the function begins: arguments that were handed over directly are not in the frame. */
  private first(): [kind: Uint8Array<ArrayBuffer>, dirty: Uint8Array<ArrayBuffer>] {
    const kind = new Uint8Array(this.width);
    const dirty = new Uint8Array(this.width);
    if (this.entry)
      for (let r = 0; r < this.args && r < WORDS; r++) {
        kind[r] = INT;
        dirty[r] = 1;
      }
    return [kind, dirty];
  }
  private start(b: Block) {
    this.kind = given(b.kind).slice();
    this.dirty = given(b.dirty).slice();
    for (let r = 0; r < this.width; r++)
      if (this.kind[r] === MIX) {
        this.kind[r] = MEM;
        this.dirty[r] = 0;
      }
  }
  /** Lets a block start with what the present state has as well. Answers whether that changed anything. */
  private join1(s: Block, force: boolean): boolean {
    const n = this.width;
    const k = this.kind;
    const d = this.dirty;
    let change = false;
    if (!s.kind || !s.dirty) {
      s.kind = new Uint8Array(n);
      s.dirty = new Uint8Array(n);
      change = true;
    }
    const next = s.kind.slice();
    for (let r = 0; r < n; r++) {
      if (!((s.live[r >> 5]! >>> (r & 31)) & 1)) {
        next[r] = MEM;
        continue;
      }
      if (next[r] !== MIX && k[r]! > next[r]!) next[r] = force ? MIX : k[r]!;
    }
    // Halves of a long or double without the other half have to go through memory.
    for (let r = 0; r < n; r++) {
      const v = next[r]!;
      if ((v === LNG || v === DBL) && next[r + 1] !== v + 1) {
        next[r] = (s.live[r >> 5]! >>> (r & 31)) & 1 ? MIX : MEM;
        if (next[r + 1] === LNG2 || next[r + 1] === DBL2) next[r + 1] = MIX;
      }
      if ((v === LNG2 || v === DBL2) && (r === 0 || next[r - 1] !== v - 1)) next[r] = MIX;
    }
    for (let r = 0; r < n; r++) {
      if (next[r] !== s.kind[r]) {
        s.kind[r] = next[r]!;
        change = true;
      }
      const held = next[r] !== MEM && next[r] !== MIX;
      if (held && d[r] && !s.dirty[r]) {
        s.dirty[r] = 1;
        change = true;
      } else if (!held && s.dirty[r]) s.dirty[r] = 0;
    }
    return change;
  }

  // Writing.

  private write(): number[] {
    this.types = [I32, I32, I32, I32, I64, I32];
    this.out = [];
    [this.kind, this.dirty] = this.first();
    const o = this.out;
    o.push(GETL, 0);
    this.k(this.base);
    o.push(0x6a, SETL, FRAME);
    if (this.entry) {
      for (let r = 0; r < WORDS; r++) this.held.set(r * 4, 2 + r);
      this.k(this.at);
      o.push(SETL, PC, GETL, 0);
      this.k(this.frame);
      o.push(0x6a);
      this.loadAt(R_DEEP);
      o.push(GTU, BR_IF);
      leb(o, this.exit(this.changed(this.full)));
    }
    const top = this.all[0]!;
    this.ready(top);
    this.ahead(top, null);
    this.tree(top);
    o.push(0x00);
    const body: number[] = [];
    const n = this.exits.size;
    const f: number[] = [];
    leb(body, this.types.length);
    for (const t of this.types) body.push(1, t);
    for (let i = 0; i <= n; i++) body.push(BLOCK, 0x40);
    append(body, o);
    this.out = f;
    let i = 0;
    for (const { list, plain } of this.exits.values()) {
      body.push(END);
      f.length = 0;
      for (const [r, kind] of list) this.spill(r, kind);
      if (plain) {
        this.nothing();
        f.push(RETURN);
      } else {
        f.push(BR);
        leb(f, n - 1 - i);
      }
      append(body, f);
      i++;
    }
    body.push(END);
    f.length = 0;
    this.store(R_PC, PC);
    this.store(R_FP, 0);
    this.store(R_LEFT, 1);
    this.nothing();
    append(body, f);
    body.push(END);
    return body;
  }
  /** Pushes what a function answers that left early. */
  private nothing() {
    this.out.push(KI, 0);
    if (this.entry && this.ret) this.out.push(this.ret === 1 ? KI : KL, 0);
  }
  private tree(b: Block) {
    const joins = b.kids.filter((k) => k.joins > 1).sort((x, y) => y.rank - x.rank);
    if (b.loop) {
      this.out.push(LOOP, 0x40);
      this.labels.push(b);
    }
    this.within(b, joins, 0);
    if (b.loop) {
      this.out.push(END);
      this.labels.pop();
    }
  }
  private within(b: Block, joins: Block[], i: number) {
    if (i < joins.length) {
      const after = joins[i]!;
      this.out.push(BLOCK, 0x40);
      this.labels.push(after);
      this.within(b, joins, i + 1);
      this.out.push(END);
      this.labels.pop();
      this.tree(after);
      return;
    }
    this.start(b);
    const code = b.code;
    const live = this.after(b);
    const lives: Uint32Array[] = [];
    for (let j = code.length - 1; j >= 0; j--) {
      this.before(code[j]!, live);
      if (leaves(code[j]!.op)) lives[j] = live.slice();
    }
    for (let j = 0; j < code.length; j++) {
      this.live = lives[j];
      this.one(code[j]!);
    }
    const q = code[code.length - 1]!;
    if (!ends(q.op) || q.op === JMP || q.op === JSUB) this.edge(b, b.to[0]!);
    else if (q.op === JBACK) {
      const t = this.blocks.get(b.to[0]!);
      const o = this.out;
      this.k(b.to[0]!);
      o.push(SETL, PC, GETL, 1, KI, 1, 0x6b, TEE, 1, EQZ);
      this.live = t?.live ?? this.full;
      this.leaveIf();
      this.edge(b, b.to[0]!);
    } else if (q.op >= JEQ && q.op <= JLEI) this.fork(b, q);
    else if (q.op === TSWITCH || q.op === LSWITCH) {
      if (q.to.length) this.choose(b, q);
      else this.leave(q.pc, lives[code.length - 1] ?? this.full);
    } else if (q.op === RET || q.op === RET1 || q.op === RET2) {
      this.out.push(GETL, 1);
      // A built-in method has put its result where the caller looks for it and ends with RET.
      if (this.entry && this.ret)
        if (this.ret === 1) this.int(q.op === RET1 ? q.a : 0);
        else this.lng(q.op === RET2 ? q.a : 0);
      this.out.push(RETURN);
    } else this.leave(q.pc, lives[code.length - 1] ?? this.full);
  }
  private depth(label: Block | number): number {
    return this.labels.length - 1 - this.labels.lastIndexOf(label);
  }
  /** Goes from `b` to the block at `pc`. */
  private edge(b: Block, pc: number) {
    const t = this.blocks.get(pc);
    const way = t ? this.way(b, t) : 0;
    if (!t || !way) {
      this.leave(pc, t?.live ?? this.full);
      return;
    }
    const kind = this.kind;
    const dirty = this.dirty;
    this.kind = kind.slice();
    this.dirty = dirty.slice();
    this.ready(t);
    if (way > 0) this.ahead(t, b.left);
    if (way < 0 || t.joins > 1) {
      this.out.push(BR);
      leb(this.out, this.depth(t));
    } else this.tree(t);
    this.kind = kind;
    this.dirty = dirty;
  }
  /** Brings every word into the form block `t` starts with. */
  private ready(t: Block) {
    const kind = given(t.kind);
    for (let r = 0; r < this.width; r++) {
      if (!((t.live[r >> 5]! >>> (r & 31)) & 1)) continue;
      const want = kind[r];
      if (want === this.kind[r]) continue;
      if (want === MEM || want === MIX) {
        if (this.dirty[r]) {
          this.spill(r, this.kind[r]!);
          this.dirty[r] = 0;
        }
      } else {
        const d = this.dirty[r]!;
        const d2 = this.dirty[r + 1]!;
        if (want === INT) {
          this.int(r);
          this.setInt(r);
          this.dirty[r] = d;
        } else if (want === FLT) {
          this.flt(r);
          this.setFlt(r);
          this.dirty[r] = d;
        } else if (want === LNG) {
          this.lng(r);
          this.setLng(r);
          this.dirty[r] = this.dirty[r + 1] = d | d2;
        } else if (want === DBL) {
          this.dbl(r);
          this.setDbl(r);
          this.dirty[r] = this.dirty[r + 1] = d | d2;
        }
      }
    }
  }
  private fork(b: Block, q: Code) {
    const o = this.out;
    if (q.to[0] === q.to[1]) {
      this.edge(b, q.to[0]!);
      return;
    }
    this.int(q.a);
    if (q.op >= JEQI) {
      this.k((q.im << 16) >> 16);
      o.push([EQ, NE, LTS, GES, GTS, LES][q.op - JEQI]!);
    } else {
      this.int(q.b);
      o.push([EQ, NE, LTS, GES, GTS, LES][q.op - JEQ]!);
    }
    o.push(IF, 0x40);
    this.labels.push(null);
    this.edge(b, q.to[0]!);
    o.push(END);
    this.labels.pop();
    this.edge(b, q.to[1]!);
  }
  private choose(b: Block, q: Code) {
    const o = this.out;
    const ways = [...new Set(q.to)];
    const n = ways.length;
    const last = q.to[q.to.length - 1]!;
    for (let i = n - 1; i >= 0; i--) {
      o.push(BLOCK, 0x40);
      this.labels.push(q.pc * 4096 + i);
    }
    this.int(q.a);
    if (q.op === TSWITCH) {
      this.k(this.u[q.im >> 2]!);
      o.push(0x6b, BR_TABLE);
      leb(o, q.to.length - 1);
      for (const t of q.to) leb(o, ways.indexOf(t));
    } else {
      o.push(SETL, Z);
      const find = (lo: number, hi: number) => {
        if (hi - lo <= 3) {
          for (let i = lo; i < hi; i++) {
            o.push(GETL, Z);
            this.k(q.keys[i]!);
            o.push(EQ, BR_IF);
            leb(o, this.depth(q.pc * 4096 + ways.indexOf(q.to[i]!)));
          }
          o.push(BR);
          leb(o, this.depth(q.pc * 4096 + ways.indexOf(last)));
          return;
        }
        const mid = (lo + hi) >> 1;
        o.push(GETL, Z);
        this.k(q.keys[mid]!);
        o.push(LTS, IF, 0x40);
        this.labels.push(null);
        find(lo, mid);
        o.push(END);
        this.labels.pop();
        find(mid, hi);
      };
      find(0, q.keys.length);
    }
    for (let i = 0; i < n; i++) {
      o.push(END);
      this.labels.pop();
      this.edge(b, ways[i]!);
    }
  }

  // Ways out. The budget and the address are in locals 1 and 2 by then.

  /** How far out the way out is that first puts `list` back into the frame. */
  private exit(list: Held[], plain = false): number {
    const key = `${plain}${list.join()}`;
    let e = this.exits.get(key);
    if (!e) this.exits.set(key, (e = { list, plain, n: this.exits.size }));
    return this.labels.length + e.n;
  }
  private changed(live: Uint32Array): Held[] {
    const list: Held[] = [];
    for (let r = 0; r < this.width; r++) {
      if (!this.dirty[r] || !((live[r >> 5]! >>> (r & 31)) & 1)) continue;
      const v = this.kind[r]!;
      if (v === LNG2 || v === DBL2) {
        if (!list.length || list[list.length - 1]![0] !== r - 1) list.push([r - 1, v - 1]);
      } else list.push([r, v]);
    }
    return list;
  }
  private leaveIf(plain?: boolean) {
    this.out.push(BR_IF);
    leb(this.out, this.dry ? 0 : this.exit(this.changed(given(this.live)), plain));
  }
  private leave(pc: number, live: Uint32Array) {
    this.k(pc);
    this.out.push(SETL, PC, BR);
    leb(this.out, this.exit(this.changed(live)));
  }
  private mark(q: Code) {
    this.k(q.pc);
    this.out.push(SETL, PC);
  }

  // Words of the frame.

  private local(r: number, kind: number): number {
    const key = r * 4 + (kind === INT ? 0 : kind === FLT ? 1 : kind === LNG ? 2 : 3);
    let i = this.held.get(key);
    if (i === undefined) {
      if (this.dry) return 0;
      this.types.push([I32, F32, I64, F64][key & 3]!);
      this.held.set(key, (i = this.types.length + 5));
    }
    return i;
  }
  private k(v: number) {
    this.out.push(KI);
    sleb(this.out, v);
  }
  private at0(offset: number) {
    this.out.push(2);
    leb(this.out, this.base + offset);
  }
  /** Word `r` of the frame, whose address, FRAME, is on the stack. */
  private word(r: number) {
    this.out.push(2);
    leb(this.out, r * 4);
  }
  private loadAt(address: number) {
    this.out.push(KI, 0, LOADI);
    this.at0(address);
  }
  private store(address: number, local: number) {
    this.out.push(KI, 0, GETL, local, STOREI);
    this.at0(address);
  }
  private fetchWord(r: number, kind: number) {
    const o = this.out;
    const i = this.local(r, kind);
    o.push(GETL, FRAME, kind === INT ? LOADI : kind === FLT ? LOADF : kind === LNG ? LOADL : LOADD);
    this.word(r);
    o.push(SETL);
    leb(o, i);
    this.kind[r] = kind;
    this.dirty[r] = 0;
    if (kind === LNG || kind === DBL) {
      this.kind[r + 1] = kind + 1;
      this.dirty[r + 1] = 0;
    }
  }
  private spill(r: number, kind: number) {
    if (kind === LNG2 || kind === DBL2) {
      r--;
      kind--;
    }
    if (kind === MEM) return;
    this.out.push(GETL, FRAME, GETL);
    leb(this.out, this.local(r, kind));
    this.out.push(kind === INT ? STOREI : kind === FLT ? STOREF : kind === LNG ? STOREL : STORED);
    this.word(r);
  }
  private get(r: number, kind: number) {
    this.out.push(GETL);
    leb(this.out, this.local(r, kind));
  }
  /** Pushes a word as an int. */
  private int(r: number) {
    const o = this.out;
    if (this.kind[r] === MEM) this.fetchWord(r, INT);
    switch (this.kind[r]) {
      case INT:
        this.get(r, INT);
        break;
      case FLT:
        this.get(r, FLT);
        o.push(0xbc);
        break;
      case LNG:
        this.get(r, LNG);
        o.push(0xa7);
        break;
      case LNG2:
        this.get(r - 1, LNG);
        o.push(KL, 32, 0x88, 0xa7);
        break;
      case DBL:
        this.get(r, DBL);
        o.push(0xbd, 0xa7);
        break;
      case DBL2:
        this.get(r - 1, DBL);
        o.push(0xbd, KL, 32, 0x88, 0xa7);
        break;
      default: // it was fetched above
    }
  }
  private flt(r: number) {
    if (this.kind[r] === MEM) this.fetchWord(r, FLT);
    if (this.kind[r] === FLT) this.get(r, FLT);
    else {
      this.int(r);
      this.out.push(0xbe);
    }
  }
  /** Pushes two words as a long. Afterwards they are held as one. */
  private lng(r: number) {
    const o = this.out;
    const k = this.kind[r];
    const k2 = this.kind[r + 1];
    if (k === LNG && k2 === LNG2) {
      this.get(r, LNG);
      return;
    }
    if (k === DBL && k2 === DBL2) {
      this.get(r, DBL);
      o.push(0xbd);
      return;
    }
    if (k === MEM && k2 === MEM) {
      this.fetchWord(r, LNG);
      this.get(r, LNG);
      return;
    }
    this.int(r);
    o.push(0xad);
    this.int(r + 1);
    o.push(0xad, KL, 32, 0x86, 0x84);
    this.setLng(r);
    this.get(r, LNG);
  }
  private dbl(r: number) {
    const k = this.kind[r];
    const k2 = this.kind[r + 1];
    if (k === DBL && k2 === DBL2) {
      this.get(r, DBL);
      return;
    }
    if (k === MEM && k2 === MEM) {
      this.fetchWord(r, DBL);
      this.get(r, DBL);
      return;
    }
    this.lng(r);
    this.out.push(0xbf);
  }
  /** Word `r` is about to be written: if it is half of a pair the other half must survive. */
  private part(r: number) {
    const v = this.kind[r];
    const o = v === LNG || v === DBL ? r + 1 : v === LNG2 || v === DBL2 ? r - 1 : -1;
    if (o < 0) return;
    this.int(o);
    this.out.push(SETL);
    leb(this.out, this.local(o, INT));
    this.kind[o] = INT;
    this.dirty[o]! |= this.dirty[r]!;
  }
  /** What is on the stack becomes word `r`. */
  private setInt(r: number) {
    this.part(r);
    this.out.push(SETL);
    leb(this.out, this.local(r, INT));
    this.kind[r] = INT;
    this.dirty[r] = 1;
  }
  private setFlt(r: number) {
    this.part(r);
    this.out.push(SETL);
    leb(this.out, this.local(r, FLT));
    this.kind[r] = FLT;
    this.dirty[r] = 1;
  }
  private setPair(r: number, kind: number) {
    if (this.kind[r] === LNG2 || this.kind[r] === DBL2) this.part(r);
    if (this.kind[r + 1] === LNG || this.kind[r + 1] === DBL) this.part(r + 1);
    this.out.push(SETL);
    leb(this.out, this.local(r, kind));
    this.kind[r] = kind;
    this.kind[r + 1] = kind + 1;
    this.dirty[r] = this.dirty[r + 1] = 1;
  }
  private setLng(r: number) {
    this.setPair(r, LNG);
  }
  private setDbl(r: number) {
    this.setPair(r, DBL);
  }

  /** The local for value `v`, for an instruction with its number. */
  private slot(op: number, v: number) {
    const k = this.keys[v]!;
    if (!this.dry && !k.local) {
      this.types.push(k.t === STATIC2 || k.t === FIELD2 ? I64 : I32);
      k.local = this.types.length + 5;
    }
    this.out.push(op);
    leb(this.out, k.local);
  }
  /** Reads ahead of loop `t` what stays the same in it, except what is there already. */
  private ahead(t: Block, have: Set<number> | null) {
    if (!t.lifts) return;
    const o = this.out;
    for (const v of t.lifts.lifted)
      if (!have?.has(v)) {
        const k = this.keys[v]!;
        const wide = k.t === STATIC2 || k.t === FIELD2;
        const base = () => {
          if (this.keys[k.base]!.t) this.slot(GETL, k.base);
          else this.int(k.base);
        };
        if (k.t < FIELD) {
          o.push(KI, 0, wide ? LOADL : LOADI);
          this.at0(k.off);
        } else {
          // Nobody has looked yet whether the object is null. Then this is 0, and is not used.
          base();
          o.push(wide ? LOADL : LOADI);
          this.at0(k.t === LENGTH ? 8 : k.off);
          if (k.t !== LENGTH) {
            o.push(wide ? KL : KI, 0);
            base();
            o.push(SELECT);
          }
        }
        this.slot(SETL, v);
      }
  }

  // Instructions.

  /** Pushes object `r`, having left when it is null. */
  private object(q: Code, r: number) {
    if (!q.sure) {
      this.mark(q);
      this.int(r);
      this.out.push(EQZ);
      this.leaveIf();
    }
    this.int(r);
  }
  /** Pushes what `load` pushes, or what it did before, and keeps it. */
  private once(q: Code, load: () => void) {
    if (q.have) this.slot(GETL, q.v);
    else {
      load();
      this.slot(TEE, q.v);
    }
  }
  /** Leaves when `c` is no index into array `b`, and pushes the address of the element less 12. Null has length 0. */
  private element(q: Code, shift: number) {
    const o = this.out;
    if (!q.sure) {
      this.mark(q);
      this.int(q.c);
      this.once(q, () => {
        this.int(q.b);
        o.push(LOADI);
        this.at0(8);
      });
      o.push(GEU);
      this.leaveIf();
    }
    this.int(q.b);
    this.int(q.c);
    if (shift) o.push(KI, shift, 0x74);
    o.push(0x6a);
  }
  /** Has the null check of field or length `offset` of `r` done, and answers what pushes the value. */
  private field(q: Code, r: number, load: number, offset: number): () => void {
    if (!q.sure) {
      this.mark(q);
      this.int(r);
      this.out.push(EQZ);
      this.leaveIf();
    }
    return () => {
      this.int(r);
      this.out.push(load);
      this.at0(offset);
    };
  }
  /** What was just written is what a later instruction would read. */
  private keep(q: Code, push: () => void) {
    if (q.v >= 0) {
      push();
      this.slot(SETL, q.v);
    }
  }
  /** Pushes whether the class record of object local 4 has `im` in its line of classes. */
  private below(im: number) {
    const o = this.out;
    const d = this.u[(im + C_DEPTH) >> 2]!;
    if (d >= CHAIN) {
      o.push(KI, 0);
      return;
    }
    o.push(GETL, Y, LOADI);
    this.at0(0);
    o.push(LOADI);
    this.at0(C_CHAIN + d * 4);
    this.k(im);
    o.push(EQ);
  }
  private about(what: number) {
    const o = this.out;
    o.push(KL);
    slebBig(o, BigInt.asIntN(64, this.jit.h));
    o.push(KI, what);
  }

  private one(q: Code) {
    const o = this.out;
    const { op, a, b, c, im } = q;
    const near = im >> 16;
    if (op >= ADD && op <= USHR && op !== DIV && op !== REM) {
      this.int(b);
      this.int(c);
      o.push([0x6a, 0x6b, 0x6c, 0, 0, 0x71, 0x72, 0x73, 0x74, 0x75, 0x76][op - ADD]!);
      this.setInt(a);
      return;
    }
    if (op >= ADDI && op <= USHRI) {
      this.int(b);
      this.k(near);
      o.push([0x6a, 0x6c, 0x71, 0x74, 0x75, 0x76][op - ADDI]!);
      this.setInt(a);
      return;
    }
    if (op >= FADD && op <= FDIV) {
      this.flt(b);
      this.flt(c);
      o.push(0x92 + op - FADD);
      this.setFlt(a);
      return;
    }
    if (op >= DADD && op <= DDIV) {
      this.dbl(b);
      this.dbl(c);
      o.push(0xa0 + op - DADD);
      this.setDbl(a);
      return;
    }
    if (op >= LD8 && op <= LD32) {
      this.element(q, [0, 1, 1, 2][op - LD8]!);
      o.push([0x2c, 0x2e, 0x2f, 0x28][op - LD8]!, [0, 1, 1, 2][op - LD8]!);
      leb(o, this.base + 12);
      this.setInt(a);
      return;
    }
    if (op >= ST8 && op <= ST32) {
      this.element(q, op - ST8);
      this.int(a);
      o.push([0x3a, 0x3b, 0x36][op - ST8]!, op - ST8);
      leb(o, this.base + 12);
      return;
    }
    switch (op) {
      case NOP:
      case JMP:
      case JBACK:
      case TSWITCH:
      case LSWITCH:
      case MULTI:
      case THROW:
      case BAD:
      case RSUB:
      case EXIT:
      case THREAD_END:
      case HOT:
      case RET:
        return;
      case MOV:
        if (this.kind[b] === FLT) {
          this.flt(b);
          this.setFlt(a);
        } else {
          this.int(b);
          this.setInt(a);
        }
        return;
      case MOV2: {
        const k = this.kind[b];
        const k2 = this.kind[b + 1];
        if (k === DBL && k2 === DBL2) {
          this.dbl(b);
          this.setDbl(a);
        } else {
          this.lng(b);
          this.setLng(a);
        }
        return;
      }
      case CONST:
        this.k(im);
        this.setInt(a);
        return;
      case JSUB:
        this.k(q.pc + 8);
        this.setInt(a);
        return;
      case NEG:
        o.push(KI, 0);
        this.int(b);
        o.push(0x6b);
        this.setInt(a);
        return;
      case DIV:
      case REM: {
        if (this.kind[b] === MEM) this.fetchWord(b, INT);
        this.mark(q);
        this.int(c);
        o.push(EQZ);
        this.leaveIf();
        // The smallest number divided by -1 does not fit.
        this.int(c);
        o.push(KI, 0x7f, EQ, IF, I32);
        if (op === DIV) {
          o.push(KI, 0);
          this.int(b);
          o.push(0x6b);
        } else o.push(KI, 0);
        o.push(ELSE);
        this.int(b);
        this.int(c);
        o.push(op === DIV ? 0x6d : 0x6f, END);
        this.setInt(a);
        return;
      }
      case LDIV:
      case LREM: {
        this.mark(q);
        this.lng(c);
        o.push(0x50);
        this.leaveIf();
        this.lng(b);
        o.push(SETL, L);
        this.lng(c);
        o.push(KL, 0x7f, 0x51, IF, I64);
        if (op === LDIV) o.push(KL, 0, GETL, L, 0x7d);
        else o.push(KL, 0);
        o.push(ELSE, GETL, L);
        this.lng(c);
        o.push(op === LDIV ? 0x7f : 0x81, END);
        this.setLng(a);
        return;
      }
      case LADD:
      case LSUB:
      case LMUL:
      case LAND:
      case LOR:
      case LXOR:
        this.lng(b);
        this.lng(c);
        o.push(op <= LMUL ? 0x7c + op - LADD : 0x83 + op - LAND);
        this.setLng(a);
        return;
      case LSHL:
      case LSHR:
      case LUSHR:
        this.lng(b);
        this.int(c);
        o.push(0xac, 0x86 + op - LSHL);
        this.setLng(a);
        return;
      case LNEG:
        o.push(KL, 0);
        this.lng(b);
        o.push(0x7d);
        this.setLng(a);
        return;
      case FNEG:
        this.flt(b);
        o.push(0x8c);
        this.setFlt(a);
        return;
      case DNEG:
        this.dbl(b);
        o.push(0x9a);
        this.setDbl(a);
        return;
      case FREM:
        this.flt(b);
        o.push(0xbb);
        this.flt(c);
        o.push(0xbb, CALLF, 2, 0xb6);
        this.setFlt(a);
        return;
      case DREM:
        this.dbl(b);
        this.dbl(c);
        o.push(CALLF, 2);
        this.setDbl(a);
        return;
      case I2L:
        this.int(b);
        o.push(0xac);
        this.setLng(a);
        return;
      case I2F:
        this.int(b);
        o.push(0xb2);
        this.setFlt(a);
        return;
      case I2D:
        this.int(b);
        o.push(0xb7);
        this.setDbl(a);
        return;
      case L2I:
        this.int(b);
        this.setInt(a);
        return;
      case L2F:
        this.lng(b);
        o.push(0xb4);
        this.setFlt(a);
        return;
      case L2D:
        this.lng(b);
        o.push(0xb9);
        this.setDbl(a);
        return;
      case F2I:
        this.flt(b);
        o.push(0xfc, 0);
        this.setInt(a);
        return;
      case F2L:
        this.flt(b);
        o.push(0xfc, 4);
        this.setLng(a);
        return;
      case F2D:
        this.flt(b);
        o.push(0xbb);
        this.setDbl(a);
        return;
      case D2I:
        this.dbl(b);
        o.push(0xfc, 2);
        this.setInt(a);
        return;
      case D2L:
        this.dbl(b);
        o.push(0xfc, 6);
        this.setLng(a);
        return;
      case D2F:
        this.dbl(b);
        o.push(0xb6);
        this.setFlt(a);
        return;
      case I2B:
        this.int(b);
        o.push(0xc0);
        this.setInt(a);
        return;
      case I2C:
        this.int(b);
        this.k(0xffff);
        o.push(0x71);
        this.setInt(a);
        return;
      case I2S:
        this.int(b);
        o.push(0xc1);
        this.setInt(a);
        return;
      case LCMP:
        this.lng(b);
        this.lng(c);
        o.push(0x55);
        this.lng(b);
        this.lng(c);
        o.push(0x53, 0x6b);
        this.setInt(a);
        return;
      // The larger less the smaller, with "not a number" falling to the side the instruction names.
      case FCMPL:
        this.flt(b);
        this.flt(c);
        o.push(0x5e);
        this.flt(b);
        this.flt(c);
        o.push(0x60, EQZ, 0x6b);
        this.setInt(a);
        return;
      case FCMPG:
        this.flt(b);
        this.flt(c);
        o.push(0x5f, EQZ);
        this.flt(b);
        this.flt(c);
        o.push(0x5d, 0x6b);
        this.setInt(a);
        return;
      case DCMPL:
        this.dbl(b);
        this.dbl(c);
        o.push(0x64);
        this.dbl(b);
        this.dbl(c);
        o.push(0x66, EQZ, 0x6b);
        this.setInt(a);
        return;
      case DCMPG:
        this.dbl(b);
        this.dbl(c);
        o.push(0x65, EQZ);
        this.dbl(b);
        this.dbl(c);
        o.push(0x63, 0x6b);
        this.setInt(a);
        return;
      case LD64:
        this.element(q, 3);
        o.push(LOADL);
        this.at0(12);
        this.setLng(a);
        return;
      case ST64:
        this.element(q, 3);
        this.lng(a);
        o.push(STOREL);
        this.at0(12);
        return;
      case STA: {
        this.element(q, 2);
        o.push(SETL, X);
        this.int(a);
        o.push(TEE, Y, IF, 0x40);
        this.labels.push(null);
        // The usual case is that the array holds just this class.
        o.push(GETL, Y, LOADI);
        this.at0(0);
        this.int(b);
        o.push(LOADI);
        this.at0(0);
        o.push(LOADI);
        this.at0(C_ELEM);
        o.push(TEE, Z, NE, IF, 0x40);
        this.labels.push(null);
        this.about(2);
        o.push(GETL, Y, GETL, Z, CALLF, 1, EQZ);
        this.leaveIf();
        o.push(END);
        this.labels.pop();
        o.push(END);
        this.labels.pop();
        o.push(GETL, X, GETL, Y, STOREI);
        this.at0(12);
        return;
      }
      case LEN:
        this.once(q, this.field(q, b, LOADI, 8));
        this.setInt(a);
        return;
      case GET:
        this.once(q, this.field(q, b, LOADI, c));
        this.setInt(a);
        return;
      case GET2:
        this.once(q, this.field(q, b, LOADL, c));
        this.setLng(a);
        return;
      case PUT:
        this.object(q, b);
        if (this.kind[a] === FLT) {
          this.flt(a);
          o.push(STOREF);
        } else {
          this.int(a);
          o.push(STOREI);
        }
        this.at0(c);
        this.keep(q, () => this.int(a));
        return;
      case PUT2:
        this.object(q, b);
        if (this.kind[a] === DBL) {
          this.dbl(a);
          o.push(STORED);
        } else {
          this.lng(a);
          o.push(STOREL);
        }
        this.at0(c);
        this.keep(q, () => this.lng(a));
        return;
      case GETS:
        this.once(q, () => this.loadAt(im));
        this.setInt(a);
        return;
      case GETS2:
        this.once(q, () => {
          o.push(KI, 0, LOADL);
          this.at0(im);
        });
        this.setLng(a);
        return;
      case PUTS:
        o.push(KI, 0);
        this.int(a);
        o.push(STOREI);
        this.at0(im);
        this.keep(q, () => this.int(a));
        return;
      case PUTS2:
        o.push(KI, 0);
        this.lng(a);
        o.push(STOREL);
        this.at0(im);
        this.keep(q, () => this.lng(a));
        return;
      case RET1:
        if (!this.entry) {
          o.push(GETL, FRAME);
          this.int(a);
          o.push(STOREI);
          this.word(0);
        }
        return;
      case RET2:
        if (!this.entry) {
          o.push(GETL, FRAME);
          this.lng(a);
          o.push(STOREL);
          this.word(0);
        }
        return;
      case NEW: {
        const size = this.u[(im + C_SIZE) >> 2]!;
        this.mark(q);
        this.loadAt(R_CUR);
        o.push(TEE, X);
        this.k(size);
        o.push(0x6a, TEE, Y);
        this.loadAt(R_END);
        o.push(GTU);
        this.leaveIf();
        this.store(R_CUR, Y);
        o.push(GETL, X);
        this.k(im);
        o.push(STOREI);
        this.at0(0);
        o.push(GETL, X);
        this.setInt(a);
        return;
      }
      case NEWA: {
        this.mark(q);
        this.int(a);
        this.k(0x3000000);
        o.push(GTU);
        this.leaveIf();
        this.loadAt(R_CUR);
        o.push(TEE, X);
        this.int(a);
        this.k(this.u[(im + C_SHIFT) >> 2]!);
        o.push(0x74);
        this.k(19);
        o.push(0x6a);
        this.k(-8);
        o.push(0x71, 0x6a, TEE, Y);
        this.loadAt(R_END);
        o.push(GTU);
        this.leaveIf();
        this.store(R_CUR, Y);
        o.push(GETL, X);
        this.k(im);
        o.push(STOREI);
        this.at0(0);
        o.push(GETL, X);
        this.int(a);
        o.push(STOREI);
        this.at0(8);
        o.push(GETL, X);
        this.setInt(a);
        return;
      }
      case CAST:
        this.mark(q);
        this.int(a);
        o.push(TEE, Y, IF, 0x40);
        this.labels.push(null);
        this.below(im);
        o.push(EQZ, IF, 0x40);
        this.labels.push(null);
        this.about(2);
        o.push(GETL, Y);
        this.k(im);
        o.push(CALLF, 1, EQZ);
        this.leaveIf();
        o.push(END);
        this.labels.pop();
        o.push(END);
        this.labels.pop();
        return;
      case INST:
        this.int(a);
        o.push(TEE, Y, IF, I32);
        if (im) {
          this.below(im);
          o.push(IF, I32, KI, 1, ELSE);
          this.about(2);
          o.push(GETL, Y);
          this.k(im);
          o.push(CALLF, 1, END);
        } else o.push(KI, 0);
        o.push(ELSE, KI, 0, END);
        this.setInt(a);
        return;
      case ENTER:
        this.object(q, a);
        o.push(TEE, X, LOADI);
        this.at0(4);
        o.push(TEE, Y, IF, 0x40);
        this.labels.push(null);
        o.push(GETL, Y);
        this.k(0xff);
        o.push(0x71);
        this.loadAt(R_TID);
        o.push(NE);
        this.leaveIf();
        o.push(END);
        this.labels.pop();
        // A lock is the owner and, from bit 8, how many times it holds it.
        o.push(GETL, X, GETL, Y);
        this.k(0xff);
        o.push(0x71, EQZ, IF, I32);
        this.loadAt(R_TID);
        o.push(ELSE, GETL, Y, END);
        this.k(0x100);
        o.push(0x6a, STOREI);
        this.at0(4);
        return;
      case LEAVE:
        this.object(q, a);
        o.push(TEE, X, LOADI);
        this.at0(4);
        o.push(TEE, Y);
        this.k(0xff);
        o.push(0x71);
        this.loadAt(R_TID);
        o.push(EQ, IF, 0x40, GETL, X, GETL, Y);
        this.k(-0x100);
        o.push(0x6a, TEE, Y, KI, 0, GETL, Y);
        this.k(0x100);
        o.push(GEU, SELECT, STOREI);
        this.at0(4);
        o.push(END);
        return;
      // Done for good once the class is ready: the core then clears the instruction.
      case INIT:
        this.mark(q);
        this.loadAt(q.pc);
        this.k(0xffff);
        o.push(0x71);
        this.leaveIf();
        return;
      case NATIVE:
        this.native(q, im);
        return;
      case CALL:
      case CALLN:
      case CALLV:
      case CALLI:
        this.call(q);
    }
  }
  /** Has the core run native `id` of the running method. */
  private native(q: Code, id: number) {
    const o = this.out;
    if (!id) return; // the constructor of Object, for one, does nothing
    const kind = this.jit.x.jm_about(this.jit.h, 3, id, 0);
    if (kind) this.shortcut(kind, 0, q.args);
    if (!this.dry) for (const [r, v] of this.changed(given(this.live))) this.spill(r, v);
    this.k(q.pc + 8);
    o.push(SETL, PC);
    this.store(R_PC, PC);
    this.store(R_FP, 0);
    this.about(0);
    o.pop();
    o.pop();
    this.k(id);
    o.push(CALLF, 0, IF, 0x40);
    this.store(R_LEFT, 1);
    this.nothing();
    o.push(RETURN, END);
    this.kind.fill(MEM);
    this.dirty.fill(0);
    if (!kind) return;
    if (this.ret) this.fetchWord(0, INT);
    o.push(END);
    this.labels.pop();
    if (this.ret) this.dirty[0] = 1;
  }
  /**
   * Opens a block and does in it what a built-in method does with its `n` arguments, from word `w`
   * of the frame on; the result becomes word `w`. Then goes to the end of the block, which the
   * caller writes. What comes before that end is for when this did not work out, which leaves
   * everything as it was.
   */
  private shortcut(kind: number, w: number, n: number, call = false) {
    const o = this.out;
    const slow = () => o.push(BR_IF, 0);
    // All of them now, as what happens in the block must not matter after it.
    for (let r = w; r < w + n; r++) if (this.kind[r] === MEM) this.fetchWord(r, INT);
    const word = (i: number) => this.int(w + i);
    const load = (offset: number) => {
      o.push(LOADI);
      this.at0(offset);
    };
    const put = (f: () => void) => {
      f();
      o.push(SETL);
      leb(o, this.local(w, INT));
    };
    const item = (count: number, shift: number, inner: boolean) => {
      // the address of an element, less 12, after a check of its index
      word(1);
      word(0);
      load(count);
      o.push(GEU);
      slow();
      return () => {
        word(0);
        if (inner) load(8);
        word(1);
        o.push(KI, shift, 0x74, 0x6a);
      };
    };
    const char = () => {
      o.push(0x2f, 1);
      leb(o, this.base + 12);
    };
    o.push(BLOCK, 0x40, BLOCK, 0x40);
    this.labels.push(null);
    // A call uses up one of the budget, and does so in the interpreter when it is the last.
    if (call) {
      o.push(GETL, 1, KI, 1, 0x6b, TEE, Y, EQZ);
      slow();
    }
    switch (kind) {
      case 1:
        put(() => {
          word(0);
          load(8);
        });
        break; // the length of a string
      case 2: {
        const at = item(8, 1, false);
        put(() => {
          at();
          char();
        });
        break;
      } // a character of a string
      case 3:
        put(() => {
          word(0);
          load(12);
        });
        break; // the length of a StringBuffer or a Vector
      case 4: {
        const at = item(12, 1, true);
        put(() => {
          at();
          char();
        });
        break;
      } // a character of a StringBuffer
      case 5: // a character added to a StringBuffer that has room
        word(0);
        load(12);
        o.push(SETL, X);
        word(0);
        load(8);
        o.push(TEE, Z, EQZ);
        slow();
        o.push(GETL, X, GETL, Z);
        load(8);
        o.push(GEU);
        slow();
        o.push(GETL, Z, GETL, X, KI, 1, 0x74, 0x6a);
        word(1);
        o.push(0x3b, 1);
        leb(o, this.base + 12);
        word(0);
        o.push(GETL, X, KI, 1, 0x6a, STOREI);
        this.at0(12);
        break;
      case 6: {
        const at = item(12, 2, true);
        put(() => {
          at();
          load(12);
        });
        break;
      } // an element of a Vector
      case 7:
        put(() => {
          word(0);
          load(12);
          o.push(EQZ);
        });
        break;
      case 8: {
        // System.arraycopy between arrays of one class
        word(0);
        o.push(EQZ);
        slow();
        word(2);
        o.push(EQZ);
        slow();
        word(0);
        load(0);
        o.push(TEE, X);
        word(2);
        load(0);
        o.push(NE);
        slow();
        o.push(GETL, X);
        load(C_SHIFT);
        o.push(TEE, X, KI, 3, GTU);
        slow();
        word(1);
        word(3);
        o.push(0x72);
        word(4);
        o.push(0x72, KI, 0, LTS);
        slow();
        word(1);
        word(4);
        o.push(0x6a);
        word(0);
        load(8);
        o.push(GTU);
        slow();
        word(3);
        word(4);
        o.push(0x6a);
        word(2);
        load(8);
        o.push(GTU);
        slow();
        for (const i of [2, 0]) {
          word(i);
          word(i + 1);
          o.push(GETL, X, 0x74, 0x6a);
          this.k(this.base + 12);
          o.push(0x6a);
        }
        word(4);
        o.push(GETL, X, 0x74, 0xfc, 0x0a, 0, 0);
        break;
      }
      case 9:
        put(() => {
          o.push(KI, 0);
          word(0);
          o.push(0x6b);
          word(0);
          word(0);
          o.push(KI, 0, LTS, SELECT);
        });
        break;
      case 10:
      case 11:
        put(() => {
          word(0);
          word(1);
          word(0);
          word(1);
          o.push(kind === 10 ? GTS : LTS, SELECT);
        });
        break;
      case 12:
        word(0);
        word(1);
        this.k(0xff000000);
        o.push(0x72, STOREI);
        this.at0(G_COLOR);
        break;
      case 13:
        put(() => {
          word(0);
          load(8);
        });
        break;
      default:
        if (kind >> 16 === 1)
          put(() => {
            word(0);
            load(kind & 0xffff);
          });
        else {
          word(0);
          word(1);
          o.push(STOREI);
          this.at0(kind & 0xffff);
        }
    }
    if (call) o.push(GETL, Y, SETL, 1);
    o.push(BR, 1, END);
  }
  private call(q: Code) {
    const o = this.out;
    const u = this.u;
    const { op, a, im, ret } = q;
    const fixed = op === CALL || op === CALLN;
    this.calls = true;
    if (this.kind[a] === LNG2 || this.kind[a] === DBL2) this.part(a);
    // The arguments are the start of the new frame. The first few are handed over as they are.
    for (let r = a + WORDS; r < a + q.args; r++)
      if (this.dirty[r]) {
        const v = this.kind[r]!;
        this.spill(r, v);
        this.dirty[r] = 0;
        if (v === LNG || v === DBL) this.dirty[r + 1] = 0;
        else if (v === LNG2 || v === DBL2) this.dirty[r - 1] = 0;
      }
    this.mark(q);
    if (op !== CALL) this.object(q, a);
    const code = fixed ? this.jit.code(im) : 0;
    const near = code && !this.dry ? this.join(im) : -1;
    if (op === CALLN) o.push(0x1a);
    const short = code && this.jit.op(code) === NATIVE ? this.jit.x.jm_about(this.jit.h, 3, u[(code >> 2) + 1]!, 0) : 0;
    if (short) this.shortcut(short, a, q.args, true);
    if (op === CALLV) {
      o.push(LOADI);
      this.at0(0);
      o.push(LOADI);
      this.at0(C_VTABLE + q.b * 4);
      o.push(SETL, X);
    }
    if (op === CALLI) {
      o.push(LOADI);
      this.at0(0);
      o.push(TEE, Y, KI, 3, 0x76);
      this.k(Math.imul(im, 31));
      o.push(0x73);
      this.k(255);
      o.push(0x71, KI, 4, 0x74, TEE, X, LOADI);
      this.at0(LINES);
      o.push(GETL, Y, NE);
      this.leaveIf();
      o.push(GETL, X, LOADI);
      this.at0(LINES + 4);
      this.k(im);
      o.push(NE);
      this.leaveIf();
      o.push(GETL, X, LOADI);
      this.at0(LINES + 8);
      o.push(SETL, X);
    }
    const mp = () => {
      if (fixed) this.k(im);
      else o.push(GETL, X);
    };
    if (near < 0) {
      // Not translated yet: the first places in the table see to it, if the core has the code ready.
      mp();
      o.push(LOADI);
      this.at0(M_HOT);
      o.push(TEE, Y, EQZ, IF, 0x40);
      this.labels.push(null);
      mp();
      o.push(LOADI);
      this.at0(M_CODE);
      o.push(EQZ);
      this.leaveIf();
      o.push(KI, 0);
      mp();
      o.push(STOREI);
      this.at0(R_A);
      o.push(KI, ret, SETL, Y, END);
      this.labels.pop();
    }
    o.push(GETL, 1, KI, 1, 0x6b, TEE, 1, EQZ);
    this.leaveIf();
    // Where to go back to, for exceptions and for the interpreter.
    if (code) {
      const link = (u[(im + M_LOCALS) >> 2]! >> 2) + a;
      o.push(GETL, FRAME);
      this.k(q.pc + 8);
      o.push(STOREI);
      this.word(link);
      o.push(GETL, FRAME, GETL, 0, STOREI);
      this.word(link + 1);
    } else {
      o.push(GETL, FRAME);
      mp();
      o.push(LOADI);
      this.at0(M_LOCALS);
      o.push(0x6a, TEE, Z);
      this.k(q.pc + 8);
      o.push(STOREI);
      this.word(a);
      o.push(GETL, Z, GETL, 0, STOREI);
      this.word(a + 1);
    }
    o.push(GETL, 0);
    this.k(a * 4);
    o.push(0x6a, GETL, 1);
    for (let i = 0; i < WORDS; i++)
      if (i < q.args) this.int(a + i);
      else o.push(KI, 0);
    if (near >= 0) {
      o.push(CALLF);
      leb(o, near);
    } else o.push(GETL, Y, CALLT, ret, 0);
    if (ret) {
      o.push(SETL);
      leb(o, this.local(a, ret === 1 ? INT : LNG));
    }
    for (let r = a; r < this.width; r++) {
      this.kind[r] = MEM;
      this.dirty[r] = 0;
    }
    // Nothing left: the callee left early, and so does this function.
    o.push(TEE, 1, EQZ);
    this.leaveIf(true);
    if (short) {
      o.push(END);
      this.labels.pop();
    }
    if (ret === 1) {
      this.kind[a] = INT;
      this.dirty[a] = 1;
    }
    if (ret === 2) {
      this.kind[a] = LNG;
      this.kind[a + 1] = LNG2;
      this.dirty[a] = this.dirty[a + 1] = 1;
    }
  }
};
