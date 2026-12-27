import fs from 'node:fs';
import { inRoot } from '../../tools/lib/paths.ts';
import { loadCore, Machine } from '../../web/src/emulator/machine/machine.ts';
import type { Bytes } from '../../web/src/shared/bytes.ts';

export interface TestPhoneOptions {
  width?: number;
  height?: number;
  hostFeatures?: number;
}

const START_MS = 1.7e12;
const WORK_IN_ONE_CALL = 20_000;
const SMALLEST_STEP_MS = 0.01;

export const loadEmulator = (): Promise<unknown> => loadCore(fs.readFileSync(inRoot('web/bin/jasm.wasm')));
export const readJar = (file: string): ArrayBuffer => new Uint8Array(fs.readFileSync(file)).buffer;

export class TestPhone {
  readonly machine: Machine;
  clockMs = START_MS;
  #log = '';

  constructor(jar: ArrayBuffer, { width = 240, height = 320, hostFeatures = 0 }: TestPhoneOptions = {}) {
    this.machine = new Machine({ jar, width, height, now: START_MS, attrs: '' });
    this.machine.hostFeatures = hostFeatures;
  }

  get log(): string {
    this.#log += this.machine.log;
    return this.#log;
  }

  run(ms: number): void {
    const end = this.clockMs + ms;
    while (this.clockMs < end) {
      const restMs = this.machine.advance(this.clockMs, WORK_IN_ONE_CALL);
      this.clockMs = Math.min(end, this.clockMs + Math.max(1, restMs));
    }
    while (this.machine.advance(this.clockMs, WORK_IN_ONE_CALL) <= 0) this.clockMs += SMALLEST_STEP_MS;
  }

  press(key: number, holdMs = 20, restMs = 20): void {
    this.machine.key(key, true);
    this.run(holdMs);
    this.machine.key(key, false);
    this.run(restMs);
  }

  picture(): Bytes {
    return this.machine.pixels();
  }
}
