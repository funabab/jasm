export const R_PC = 16;
export const R_FP = 20;
export const R_A = 24;
export const R_B = 28;
export const R_LIMIT = 32;
export const R_CUR = 36;
export const R_END = 40;
export const R_TID = 44;
export const R_LEFT = 56;
export const R_DEEP = 60;

export const M_CODE = 0;
export const M_LOCALS = 4;
export const M_FRAME = 8;
export const M_HOT = 16;
export const M_SHAPE = 20;

export const C_SIZE = 4;
export const C_ELEM = 16;
export const C_SHIFT = 20;
export const C_DEPTH = 24;
export const C_CHAIN = 28;
export const CHAIN_LEN = 12;
export const C_VTABLE = 76;

export const GRAPHICS_COLOR = 40;

export const OBJECT_CLASS = 0;
export const OBJECT_LOCK = 4;
export const ARRAY_LENGTH = 8;
export const ARRAY_ELEMENTS = 12;

const HEAP_BASE = 0xf00000;
const INTERFACE_CACHE_LINE_BYTES = 16;
export const INTERFACE_CACHE_LINES = 256;
export const INTERFACE_CACHE = HEAP_BASE - INTERFACE_CACHE_LINES * INTERFACE_CACHE_LINE_BYTES;

export const GUEST_BYTES = 0x4000000;
export const MOST_ELEMENTS = 0x3000000;
export const INSTRUCTION_BYTES = 8;
export const OPCODE_MASK = 0xffff;
export const OBJECT_ALIGNMENT = 8;

export const argumentWordsOf = (shape: number): number => shape & 0xff;
export const resultWordsOf = (shape: number): number => (shape >> 8) & 3;
export const needsLocalsForHandlers = (shape: number): boolean => (shape & 0x10000) !== 0;

export const STRING_LENGTH = ARRAY_LENGTH;
export const BUFFER_ARRAY = 8;
export const BUFFER_COUNT = 12;
export const BOXED_VALUE = 8;
