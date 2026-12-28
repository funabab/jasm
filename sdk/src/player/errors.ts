import { AppError, BROWSER_REQUIREMENTS, errorMessage } from '../../../web/src/shared/errors.ts';
import type { ErrorKind } from '../../../web/src/shared/errors.ts';
import type { JasmErrorCode } from '../types.ts';
import { JasmError } from './jasm-error.ts';

const HOW_TO_SERVE_FILES =
  'Its worker, sound and emulator files have to be served beside index.js, and a content security policy has to allow them. With Vite 5, 6 or 7 add ' +
  "optimizeDeps: { exclude: ['jasm-player'] } to vite.config. Otherwise copy node_modules/jasm-player/dist/files to a " +
  "public folder and call setFilesFolder('/that/folder/') first.";

const CODE_OF_KIND: Partial<Record<ErrorKind, JasmErrorCode>> = {
  offline: 'offline',
  'site-file-missing': 'files-missing',
  'browser-too-old': 'browser-too-old',
  'damaged-file': 'jar-damaged',
  'emulator-crash': 'emulator-crash',
  'not-responding': 'not-responding',
  'game-error': 'game-error',
};

function explain(code: JasmErrorCode, reason: string): string {
  if (code === 'files-missing') return `jasm-player did not get its own files (${reason}). ${HOW_TO_SERVE_FILES}`;
  if (code === 'browser-too-old') return `This browser cannot run jasm-player. ${BROWSER_REQUIREMENTS}`;
  if (code === 'emulator-crash') return `The emulator failed: ${reason}`;
  if (code === 'not-responding') return 'The game stopped answering.';
  return reason;
}

export function errorOfKind(kind: ErrorKind | undefined, reason: string, cause?: unknown): JasmError {
  const code = (kind && CODE_OF_KIND[kind]) ?? 'game-error';
  return new JasmError(code, explain(code, reason), cause);
}

export const toJasmError = (e: unknown): JasmError =>
  e instanceof JasmError ? e : errorOfKind(e instanceof AppError ? e.kind : undefined, errorMessage(e), e);

export const TEXT_FOR_VISITORS: Record<JasmErrorCode, string> = {
  'jar-missing': 'This game was not found.',
  'jar-blocked': 'This game cannot be loaded.',
  'jar-damaged': 'This file is not a phone game, or it is damaged.',
  offline: 'No connection.',
  'files-missing': 'The player did not load.',
  'browser-too-old': `This browser cannot run the game. ${BROWSER_REQUIREMENTS}`,
  'game-error': 'The game stopped with an error.',
  'emulator-crash': 'The game stopped with an error.',
  'not-responding': 'The game stopped answering.',
  'storage-failed': 'The storage does not answer.',
  'moment-outdated': 'This moment was saved by another version of the player.',
  'not-running': 'No game is running.',
  'wrong-use': 'This game cannot be loaded.',
};

export const ignoreShownError = (e: unknown): void => {
  if (!(e instanceof JasmError)) reportError(e);
};
