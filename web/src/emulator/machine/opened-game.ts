import type { MachineOptions } from '../messages.ts';
import type { CoreMemory } from './core-memory.ts';
import { clearUsedPages, packMemory, unpackedSize, unpackIntoZeros, type Place, type Snapshot } from './snapshot.ts';

const SAMPLE_RATE = 44100;
const BYTES_PER_SAMPLE = 8;
export const SOUND_BYTES = SAMPLE_RATE * BYTES_PER_SAMPLE;
const WASM_PAGE = 65536;

export function openGame(memory: CoreMemory, options: MachineOptions): Place {
  const { jar, save, width, height, now, zone = 0 } = options;
  const attributes = new TextEncoder().encode(options.attrs ?? '');
  const h = memory.lend(jar, (jarAt, jarSize) =>
    memory.lend(save, (saveAt, saveSize) =>
      memory.lend(attributes, (attributesAt, attributesSize) =>
        memory.core.jm_open(jarAt, jarSize, width, height, now, zone, saveAt, saveSize, attributesAt, attributesSize),
      ),
    ),
  );
  const px = memory.allocate(width * height * 4);
  return { width, height, h, px, sound: memory.allocate(SOUND_BYTES) };
}

export function restoreInto(memory: CoreMemory, snapshot: Snapshot): Place {
  const usedBefore = memory.buffer.byteLength;
  const missing = unpackedSize(snapshot) - usedBefore;
  if (missing > 0) memory.core.memory.grow(Math.ceil(missing / WASM_PAGE));
  const all = new Uint8Array(memory.buffer);
  all.fill(0, 0, usedBefore);
  unpackIntoZeros(snapshot, all);
  return placeOf(snapshot);
}

export function restoreInPlace(memory: CoreMemory, snapshot: Snapshot): Place | null {
  const all = new Uint8Array(memory.buffer);
  if (unpackedSize(snapshot) > all.length) return null;
  clearUsedPages(all);
  unpackIntoZeros(snapshot, all);
  return placeOf(snapshot);
}

const placeOf = ({ width, height, h, px, sound }: Place): Place => ({ width, height, h, px, sound });

export const takeSnapshot = (memory: CoreMemory, place: Place): Snapshot => ({
  ...place,
  memory: packMemory(new Uint8Array(memory.buffer)),
});
