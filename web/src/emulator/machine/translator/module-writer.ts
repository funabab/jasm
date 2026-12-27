import type { Abi } from '../abi.ts';
import {
  DIRECT_ARGUMENTS,
  IMPORTED_FUNCTIONS,
  PARAM_BUDGET,
  PARAM_FRAME,
  SIGNATURE_ABOUT,
  SIGNATURE_ENTRANCE,
  SIGNATURE_NATIVE,
  SIGNATURE_REMAINDER,
  SIGNATURES,
} from './calling-convention.ts';
import * as Wasm from './wasm-opcodes.ts';
import {
  appendAll,
  appendSection,
  appendUnsigned,
  encodeName,
  SECTION_CODE,
  SECTION_EXPORTS,
  SECTION_FUNCTIONS,
  SECTION_IMPORTS,
  SECTION_TYPES,
  WASM_HEADER,
} from './wasm-encoding.ts';

const IMPORT_MODULE = 'j';
const KIND_FUNCTION = 0;
const KIND_TABLE = 1;
const KIND_MEMORY = 2;
const UNBOUNDED = 0;

export interface FunctionCode {
  body: number[];
  isMethod: boolean;
  argumentWords: number;
  resultWords: number;
}

export const importsFor = (core: Abi, table: WebAssembly.Table): WebAssembly.Imports => ({
  [IMPORT_MODULE]: { n: core.jm_native, a: core.jm_about, r: core.jm_rem, m: core.memory, t: table },
});

export function encodeModule(functions: FunctionCode[], guestBase: number): Uint8Array<ArrayBuffer> {
  const signatures = functions.map(({ resultWords }) => resultWords);
  const bodies = functions.map(({ body }) => body);
  functions.forEach((method, i) => {
    if (!method.isMethod) return;
    signatures.push(SIGNATURE_ENTRANCE);
    bodies.push(encodeEntrance(method, i + IMPORTED_FUNCTIONS, guestBase));
  });

  const module = [...WASM_HEADER];
  appendSection(module, SECTION_TYPES, SIGNATURES);
  appendSection(module, SECTION_IMPORTS, [
    5,
    ...encodeImport('n', KIND_FUNCTION, SIGNATURE_NATIVE),
    ...encodeImport('a', KIND_FUNCTION, SIGNATURE_ABOUT),
    ...encodeImport('r', KIND_FUNCTION, SIGNATURE_REMAINDER),
    ...encodeImport('m', KIND_MEMORY, UNBOUNDED, 1),
    ...encodeImport('t', KIND_TABLE, Wasm.TYPE_FUNCTION_REFERENCE, UNBOUNDED, 1),
  ]);
  appendList(module, SECTION_FUNCTIONS, signatures, (out, signature) => out.push(signature));
  appendList(module, SECTION_EXPORTS, bodies, (out, _, i) => {
    out.push(...encodeName(String(i)), KIND_FUNCTION);
    appendUnsigned(out, i + IMPORTED_FUNCTIONS);
  });
  appendList(module, SECTION_CODE, bodies, (out, body) => {
    appendUnsigned(out, body.length);
    appendAll(out, body);
  });
  return Uint8Array.from(module);
}

function appendList<T>(
  module: number[],
  section: number,
  items: T[],
  append: (out: number[], item: T, i: number) => void,
) {
  const content: number[] = [];
  appendUnsigned(content, items.length);
  items.forEach((item, i) => append(content, item, i));
  appendSection(module, section, content);
}

const encodeImport = (name: string, ...description: number[]) => [
  ...encodeName(IMPORT_MODULE),
  ...encodeName(name),
  ...description,
];

function encodeEntrance({ argumentWords, resultWords }: FunctionCode, target: number, guestBase: number): number[] {
  const result = 2;
  const isPair = resultWords === 2;
  const body = resultWords ? [1, 1, isPair ? Wasm.TYPE_I64 : Wasm.TYPE_I32] : [0];
  const frameWord = (word: number) => {
    body.push(2);
    appendUnsigned(body, guestBase + word * 4);
  };
  body.push(Wasm.LOCAL_GET, PARAM_FRAME, Wasm.LOCAL_GET, PARAM_BUDGET);
  for (let i = 0; i < DIRECT_ARGUMENTS; i++)
    if (i < argumentWords) {
      body.push(Wasm.LOCAL_GET, PARAM_FRAME, Wasm.I32_LOAD);
      frameWord(i);
    } else body.push(Wasm.I32_CONST, 0);
  body.push(Wasm.CALL_FUNCTION);
  appendUnsigned(body, target);
  if (resultWords) {
    body.push(Wasm.LOCAL_SET, result, Wasm.LOCAL_TEE, PARAM_BUDGET, Wasm.IF, Wasm.NO_RESULT);
    body.push(Wasm.LOCAL_GET, PARAM_FRAME, Wasm.LOCAL_GET, result, isPair ? Wasm.I64_STORE : Wasm.I32_STORE);
    frameWord(0);
    body.push(Wasm.END, Wasm.LOCAL_GET, PARAM_BUDGET);
  }
  body.push(Wasm.END);
  return body;
}

type HostMethod = (...args: number[]) => number | (number | bigint)[];

export function wrapAsMethod(resultWords: number, run: HostMethod): WebAssembly.ExportValue | undefined {
  const module = [...WASM_HEADER];
  appendSection(module, SECTION_TYPES, SIGNATURES);
  appendSection(module, SECTION_IMPORTS, [1, ...encodeImport('f', KIND_FUNCTION, resultWords)]);
  appendSection(module, SECTION_EXPORTS, [1, ...encodeName('f'), KIND_FUNCTION, 0]);
  return new WebAssembly.Instance(new WebAssembly.Module(Uint8Array.from(module)), { [IMPORT_MODULE]: { f: run } })
    .exports.f;
}
