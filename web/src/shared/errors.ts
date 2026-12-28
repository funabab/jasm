export type ErrorKind =
  | 'offline'
  | 'archive-unavailable'
  | 'download-interrupted'
  | 'withdrawn'
  | 'wrong-file'
  | 'file-missing'
  | 'site-file-missing'
  | 'browser-too-old'
  | 'damaged-file'
  | 'emulator-crash'
  | 'not-responding'
  | 'game-error'
  | 'game-ended';

export const BROWSER_REQUIREMENTS = 'It needs Safari 16.4, Chrome 91 or Firefox 114, or a later one.';

export class AppError extends Error {
  readonly kind: ErrorKind;
  readonly httpStatus: number | undefined;
  constructor(kind: ErrorKind, message: string = kind, cause?: unknown, httpStatus?: number) {
    super(message, { cause });
    this.name = 'AppError';
    this.kind = kind;
    this.httpStatus = httpStatus;
  }
}

export const isOnline = (): boolean => globalThis.navigator?.onLine !== false;
export const errorKind = (e: unknown): ErrorKind | undefined => (e instanceof AppError ? e.kind : undefined);
export const errorName = (e: unknown): string => (e instanceof Error ? e.name : '');
export const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const FILE_CANNOT_RUN = /is not a JAR|main class .* is missing|is not a MIDlet|code is damaged/;
export const gameFaultKind = (coreMessage: string): ErrorKind =>
  FILE_CANNOT_RUN.test(coreMessage) ? 'damaged-file' : 'game-error';
