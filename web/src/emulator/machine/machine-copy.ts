import type { Bytes } from '../../shared/bytes.ts';
import { SET_TRANSLATION } from './abi.ts';
import { CoreMemory } from './core-memory.ts';
import { restoreInPlace, restoreInto } from './opened-game.ts';
import type { Place, Snapshot } from './snapshot.ts';

export class MachineCopy {
  readonly #memory: CoreMemory;
  #place: Place;

  constructor(core: WebAssembly.Module | ArrayBuffer, snapshot: Snapshot) {
    this.#memory = new CoreMemory(core instanceof WebAssembly.Module ? core : new WebAssembly.Module(core));
    this.#place = restoreInto(this.#memory, snapshot);
    this.#interpretOnly();
  }

  become(snapshot: Snapshot): boolean {
    const place = restoreInPlace(this.#memory, snapshot);
    if (!place) return false;
    this.#place = place;
    this.#interpretOnly();
    return true;
  }

  #interpretOnly(): void {
    this.#memory.core.jm_set(this.#place.h, SET_TRANSLATION, 0);
  }

  get memory(): ArrayBuffer {
    return this.#memory.buffer;
  }

  advance(now: number, budget: number): number {
    return this.#memory.core.jm_advance(this.#place.h, now, budget);
  }

  key(code: number, isDown: boolean): void {
    this.#memory.core.jm_key(this.#place.h, code, +isDown);
  }

  pixels(): Bytes {
    const { h, px, width, height } = this.#place;
    const size = width * height * 4;
    this.#memory.core.jm_pixels(h, px, size);
    return this.#memory.bytesAt(px, size).slice();
  }
}
