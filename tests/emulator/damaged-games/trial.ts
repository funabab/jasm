import { Worker } from 'node:worker_threads';
import { isArrayBuffer, isNumber, isString, recordOf } from '../../../web/src/shared/guards.ts';
import { errorMessage } from '../../../web/src/shared/errors.ts';

interface WorkerOptions {
  wasm: string;
  step: Int32Array;
}
export interface TrialRequest {
  jar: ArrayBuffer;
  number: number;
}

export const TRIAL_STEP = { manifest: 1, opening: 2, playing: 3 } as const;
const STEP_NAMES = ['starting', 'reading its manifest', 'opening', 'playing'];
const HANGS_AFTER_MS = 5000;

const isInt32Array = (value: unknown): value is Int32Array => value instanceof Int32Array;
export const isWorkerOptions = recordOf<WorkerOptions>({ wasm: isString, step: isInt32Array }, {});
export const isTrialRequest = recordOf<TrialRequest>({ jar: isArrayBuffer, number: isNumber }, {});

export class Trial {
  readonly #wasm: string;
  readonly #step = new Int32Array(new SharedArrayBuffer(4));
  #worker: Worker | null = null;

  constructor(wasm: string) {
    this.#wasm = wasm;
  }

  async play(jar: Buffer, number: number): Promise<string> {
    const worker = (this.#worker ??= await this.#startWorker());
    let timer: NodeJS.Timeout | undefined;
    const result = await new Promise<string>((resolve) => {
      timer = setTimeout(() => resolve(`HANG while ${STEP_NAMES[this.#step[0] ?? 0]}`), HANGS_AFTER_MS);
      worker.once('message', (message: unknown) => resolve(String(message)));
      worker.once('error', (e) => resolve(`CRASH of the worker: ${errorMessage(e)}`));
      const request: TrialRequest = { jar: new Uint8Array(jar).buffer, number };
      worker.postMessage(request);
    });
    clearTimeout(timer);
    worker.removeAllListeners('error');
    worker.removeAllListeners('message');
    if (/^HANG|of the worker/.test(result)) await this.close();
    return result;
  }

  async close(): Promise<void> {
    await this.#worker?.terminate();
    this.#worker = null;
  }

  async #startWorker(): Promise<Worker> {
    this.#step[0] = 0;
    const options: WorkerOptions = { wasm: this.#wasm, step: this.#step };
    const worker = new Worker(new URL('trial-worker.ts', import.meta.url), { workerData: options });
    await new Promise((resolve) => {
      worker.once('message', resolve);
    });
    return worker;
  }
}
