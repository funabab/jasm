import { TYPE_F64, TYPE_FUNCTION, TYPE_I32, TYPE_I64 } from './wasm-opcodes.ts';

export const DIRECT_ARGUMENTS = 4;

export const PARAM_FRAME = 0;
export const PARAM_BUDGET = 1;
export const PARAM_ARGUMENTS = 2;
export const PARAMETERS = PARAM_ARGUMENTS + DIRECT_ARGUMENTS;

export const LOCAL_RESUME_AT = 6;
export const LOCAL_TEMP_1 = 7;
export const LOCAL_TEMP_2 = 8;
export const LOCAL_TEMP_3 = 9;
export const LOCAL_TEMP_LONG = 10;
export const LOCAL_FRAME_POINTER = 11;
export const FIXED_LOCALS = [TYPE_I32, TYPE_I32, TYPE_I32, TYPE_I32, TYPE_I64, TYPE_I32];

export const IMPORT_NATIVE = 0;
export const IMPORT_ABOUT = 1;
export const IMPORT_REMAINDER = 2;
export const IMPORTED_FUNCTIONS = 3;

export const SIGNATURE_NATIVE = 3;
export const SIGNATURE_ABOUT = 4;
export const SIGNATURE_REMAINDER = 5;
export const SIGNATURE_ENTRANCE = 6;

const signature = (parameters: number[], results: number[]) => [
  TYPE_FUNCTION,
  parameters.length,
  ...parameters,
  results.length,
  ...results,
];
const METHOD_PARAMETERS = Array<number>(PARAMETERS).fill(TYPE_I32);
export const SIGNATURES = [
  7,
  ...signature(METHOD_PARAMETERS, [TYPE_I32]),
  ...signature(METHOD_PARAMETERS, [TYPE_I32, TYPE_I32]),
  ...signature(METHOD_PARAMETERS, [TYPE_I32, TYPE_I64]),
  ...signature([TYPE_I64, TYPE_I32], [TYPE_I32]),
  ...signature([TYPE_I64, TYPE_I32, TYPE_I32, TYPE_I32], [TYPE_I32]),
  ...signature([TYPE_F64, TYPE_F64], [TYPE_F64]),
  ...signature([TYPE_I32, TYPE_I32], [TYPE_I32]),
];
