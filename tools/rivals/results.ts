import fs from 'node:fs';
import path from 'node:path';
import { isRecord } from '../../web/src/shared/guards.ts';
import { emulators } from './emulators.ts';
import type { Emulator } from './emulators.ts';

export const chooseEmulators = (ids: string | null): [id: string, emulator: Emulator][] =>
  Object.entries(emulators).filter(([id]) => !ids || ids.split(',').includes(id));

export class ResultFile {
  readonly #file: string;
  readonly #results: Record<string, unknown>;

  constructor(file: string) {
    this.#file = path.resolve(file);
    const kept: unknown = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
    this.#results = isRecord(kept) ? kept : {};
  }

  save(id: string, result: object): void {
    this.#results[id] = { ...result, when: new Date().toISOString() };
    fs.writeFileSync(this.#file, JSON.stringify(this.#results, null, 1));
  }

  screenshotOf(id: string): string {
    return `${this.#file.replace(/\.json$/, '')}-${id}.png`;
  }
}
