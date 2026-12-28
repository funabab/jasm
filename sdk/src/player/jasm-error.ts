import type { JasmErrorCode } from '../types.ts';

export class JasmError extends Error {
  readonly code: JasmErrorCode;

  constructor(code: JasmErrorCode, message: string, cause?: unknown) {
    super(message, { cause });
    this.name = 'JasmError';
    this.code = code;
  }
}
