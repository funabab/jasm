import { errorMessage } from '../../../web/src/shared/errors.ts';
import { isNumber, isRecord, isString } from '../../../web/src/shared/guards.ts';
import { JasmError } from '../player/jasm-error.ts';
import type { JasmErrorCode } from '../types.ts';

export type Answers = Record<string, (...values: unknown[]) => unknown>;

const ERROR_CODES: Record<JasmErrorCode, true> = {
  'jar-missing': true,
  'jar-blocked': true,
  'jar-damaged': true,
  offline: true,
  'files-missing': true,
  'browser-too-old': true,
  'game-error': true,
  'emulator-crash': true,
  'not-responding': true,
  'storage-failed': true,
  'moment-outdated': true,
  'not-running': true,
  'wrong-use': true,
};
const isErrorCode = (v: unknown): v is JasmErrorCode => isString(v) && Object.hasOwn(ERROR_CODES, v);

export const describeError = (e: unknown): { message: string; code?: JasmErrorCode } => ({
  message: errorMessage(e),
  code: e instanceof JasmError ? e.code : undefined,
});

export function readError(description: unknown): Error {
  const { message, code } = isRecord(description) ? description : {};
  const text = isString(message) ? message : 'It failed without a reason.';
  return isErrorCode(code) ? new JasmError(code, text) : new Error(text);
}

export class Line {
  private readonly port: MessagePort;
  private answers: Answers = {};
  private readonly waiting = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
  private asked = 0;

  constructor(port: MessagePort) {
    this.port = port;
  }

  answerWith(answers: Answers): void {
    this.answers = answers;
    this.port.onmessage = ({ data }: MessageEvent<unknown>) => void this.hear(data);
  }

  ask(name: string, ...values: unknown[]): Promise<unknown> {
    const id = ++this.asked;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.port.postMessage({ id, name, values });
    });
  }

  tell(name: string, ...values: unknown[]): void {
    this.port.postMessage({ name, values });
  }

  close(): void {
    this.port.close();
    for (const { reject } of this.waiting.values()) reject(new Error('The player was closed.'));
    this.waiting.clear();
  }

  private async hear(message: unknown) {
    if (!isRecord(message)) return;
    if (isNumber(message.answerTo)) this.takeAnswer(message.answerTo, message);
    else if (isString(message.name) && Array.isArray(message.values))
      await this.answer(message.name, message.values, message.id);
  }

  private takeAnswer(id: number, { value, error }: Record<string, unknown>) {
    const asked = this.waiting.get(id);
    this.waiting.delete(id);
    if (error) asked?.reject(readError(error));
    else asked?.resolve(value);
  }

  private async answer(name: string, values: unknown[], id: unknown) {
    const answer = Object.hasOwn(this.answers, name) ? this.answers[name] : undefined;
    try {
      const value = await answer?.(...values);
      if (isNumber(id)) this.port.postMessage({ answerTo: id, value });
    } catch (e) {
      if (isNumber(id)) this.port.postMessage({ answerTo: id, error: describeError(e) });
      else console.error('jasm-player:', e);
    }
  }
}
