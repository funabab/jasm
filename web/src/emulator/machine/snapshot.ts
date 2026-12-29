import type { Bytes } from '../../shared/bytes.ts';

export interface Place {
  width: number;
  height: number;
  h: bigint;
  px: number;
  sound: number;
}

export interface Snapshot extends Place {
  memory: Bytes;
}

const PAGE = 4096;
const WORDS_PER_PAGE = PAGE / 4;
const MAGIC = 0x504e534a;
const HEADER = 8;
const RUN_HEADER = 8;

const viewOf = (bytes: Bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.length);

function firstUsedWord(words: Uint32Array, page: number): number | null {
  const end = (page + 1) * WORDS_PER_PAGE;
  let i = page * WORDS_PER_PAGE;
  while (i < end && words[i] === 0) i++;
  return i < end ? i : null;
}

function isEmpty(words: Uint32Array, page: number): boolean {
  const end = (page + 1) * WORDS_PER_PAGE;
  let used = 0;
  for (let i = page * WORDS_PER_PAGE; i < end && !used; i += 8) {
    used = (words[i] ?? 0) | (words[i + 1] ?? 0) | (words[i + 2] ?? 0) | (words[i + 3] ?? 0);
    used |= (words[i + 4] ?? 0) | (words[i + 5] ?? 0) | (words[i + 6] ?? 0) | (words[i + 7] ?? 0);
  }
  return !used;
}

export function packMemory(memory: Bytes): Bytes {
  const words = new Uint32Array(memory.buffer, memory.byteOffset, memory.length >> 2);
  const pages = memory.length / PAGE;
  const runs: { first: number; pages: number }[] = [];
  let usedPages = 0;
  for (let page = 0; page < pages; page++) {
    if (isEmpty(words, page)) continue;
    const last = runs.at(-1);
    if (last && last.first + last.pages === page) last.pages++;
    else runs.push({ first: page, pages: 1 });
    usedPages++;
  }
  const packed = new Uint8Array(HEADER + runs.length * RUN_HEADER + usedPages * PAGE);
  const view = viewOf(packed);
  view.setUint32(0, MAGIC, true);
  view.setUint32(4, pages, true);
  let at = HEADER;
  for (const run of runs) {
    view.setUint32(at, run.first, true);
    view.setUint32(at + 4, run.pages, true);
    at += RUN_HEADER;
    packed.set(memory.subarray(run.first * PAGE, (run.first + run.pages) * PAGE), at);
    at += run.pages * PAGE;
  }
  return packed;
}

export function unpackedSize({ memory }: Snapshot): number {
  if (memory.length < HEADER || viewOf(memory).getUint32(0, true) !== MAGIC) throw new Error('this is not a snapshot');
  return viewOf(memory).getUint32(4, true) * PAGE;
}

export function* storedRuns({ memory }: Snapshot): Generator<{ start: number; bytes: Bytes }, void> {
  const view = viewOf(memory);
  for (let at = HEADER; at < memory.length;) {
    const start = view.getUint32(at, true) * PAGE;
    const size = view.getUint32(at + 4, true) * PAGE;
    at += RUN_HEADER;
    yield { start, bytes: memory.subarray(at, at + size) };
    at += size;
  }
}

export function unpackIntoZeros(snapshot: Snapshot, zeros: Bytes): void {
  for (const { start, bytes } of storedRuns(snapshot)) zeros.set(bytes, start);
}

export function clearUsedPages(memory: Bytes): void {
  const words = new Uint32Array(memory.buffer);
  for (let page = memory.length / PAGE - 1; page >= 0; page--) {
    const first = firstUsedWord(words, page);
    if (first !== null) words.fill(0, first, (page + 1) * WORDS_PER_PAGE);
  }
}
