import type { Bytes } from '../../shared/bytes.ts';

export const CELL_COLUMNS = 12;
const CELL_ROWS = 16;
export const CELL_COUNT = CELL_COLUMNS * CELL_ROWS;

const SAMPLES_ACROSS_CELL = 4;
const COLOUR_SAMPLE_STEP = 5;
const COARSE_COLOURS = 64;
const COARSE_SAMPLE_STEP = 7;
const HASH_START = 2166136261;
const HASH_FACTOR = 16777619;

const addToHash = (hash: number, value: number) => Math.imul(hash ^ value, HASH_FACTOR);
const toPixels = (bgra: Bytes) => new Uint32Array(bgra.buffer, bgra.byteOffset, bgra.length >> 2);

export function hashCells(bgra: Bytes, width: number, height: number): Uint32Array {
  const pixels = toPixels(bgra);
  const cells = new Uint32Array(CELL_COUNT);
  for (let row = 0; row < CELL_ROWS; row++)
    for (let column = 0; column < CELL_COLUMNS; column++) {
      let hash = HASH_START;
      for (let j = 0; j < SAMPLES_ACROSS_CELL; j++)
        for (let i = 0; i < SAMPLES_ACROSS_CELL; i++) {
          const x = Math.floor(((column + (i + 0.5) / SAMPLES_ACROSS_CELL) * width) / CELL_COLUMNS);
          const y = Math.floor(((row + (j + 0.5) / SAMPLES_ACROSS_CELL) * height) / CELL_ROWS);
          hash = addToHash(hash, pixels[y * width + x] ?? 0);
        }
      cells[row * CELL_COLUMNS + column] = hash >>> 0;
    }
  return cells;
}

export function hashFrame(cells: Uint32Array): number {
  let hash = HASH_START;
  for (const cell of cells) hash = addToHash(hash, cell);
  return hash >>> 0;
}

export function shareOfChangedCells(cells: Uint32Array, others: Uint32Array): number {
  let changed = 0;
  for (let i = 0; i < cells.length; i++) if (cells[i] !== others[i]) changed++;
  return changed / cells.length;
}

export const changeFromNearest = (cells: Uint32Array, frames: Uint32Array[]): number =>
  Math.min(...frames.map((frame) => shareOfChangedCells(cells, frame)));

const coarseColour = (bgra: Bytes, at: number) =>
  ((bgra[at] ?? 0) >> 6) | (((bgra[at + 1] ?? 0) >> 6) << 2) | (((bgra[at + 2] ?? 0) >> 6) << 4);

export function nameScreen(bgra: Bytes, width: number, height: number, unsteadyCells: Uint8Array): string {
  let name = '';
  for (let row = 0; row < CELL_ROWS; row += 2)
    for (let column = 0; column < CELL_COLUMNS; column += 2) {
      const x = Math.floor(((column + 0.5) * width) / CELL_COLUMNS);
      const y = Math.floor(((row + 0.5) * height) / CELL_ROWS);
      const isUnsteady = unsteadyCells[row * CELL_COLUMNS + column];
      name += isUnsteady ? '_' : coarseColour(bgra, (y * width + x) * 4).toString(36);
    }
  return name;
}

export function coarseColourShares(bgra: Bytes): Float32Array {
  const counts = new Float32Array(COARSE_COLOURS);
  let samples = 0;
  for (let at = 0; at < bgra.length; at += 4 * COARSE_SAMPLE_STEP) {
    const colour = coarseColour(bgra, at);
    counts[colour] = (counts[colour] ?? 0) + 1;
    samples++;
  }
  return counts.map((count) => count / samples);
}

export const colourDifference = (shares: Float32Array, others: Float32Array): number =>
  shares.reduce((sum, share, i) => sum + Math.abs(share - (others[i] ?? 0)), 0) / 2;

function measureColours(bgra: Bytes): { colours: number; largestShare: number } {
  const pixels = toPixels(bgra);
  const counts = new Map<number, number>();
  for (let i = 0; i < pixels.length; i += COLOUR_SAMPLE_STEP) {
    const colour = pixels[i] ?? 0;
    counts.set(colour, (counts.get(colour) ?? 0) + 1);
  }
  return {
    colours: counts.size,
    largestShare: (Math.max(...counts.values()) * COLOUR_SAMPLE_STEP) / pixels.length,
  };
}

export function isPageOfText(bgra: Bytes): boolean {
  const { colours, largestShare } = measureColours(bgra);
  return colours < 16 || largestShare > 0.7;
}

export function isNearlyEmpty(bgra: Bytes): boolean {
  const { colours, largestShare } = measureColours(bgra);
  return largestShare >= 0.88 || colours < 6;
}
