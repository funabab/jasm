import type { WordSet } from './word-set.ts';

export const NO_VALUE = -1;

export interface Piece {
  address: number;
  method: number;
  isMethodStart: boolean;
}

export interface Instruction {
  address: number;
  op: number;
  a: number;
  b: number;
  c: number;
  immediate: number;
  targets: number[];
  caseKeys: number[];
  argumentWords: number;
  resultWords: number;
  value: number;
  isValueHeld: boolean;
  isChecked: boolean;
}

export interface Loop {
  changedWords: Set<number>;
  changedPlaces: Set<number>;
  hasCalls: boolean;
  readAhead: Set<number>;
  liveAtHead: WordSet;
}

export interface Knowledge {
  copyOf: Int32Array;
  held: Set<number>;
  nonNull: Set<number>;
}

export interface Block {
  address: number;
  code: Instruction[];
  targets: number[];
  position: number;
  dominator: Block | null;
  dominated: Block[];
  predecessors: Block[];
  forwardEntries: number;
  isLoopHead: boolean;
  reads: WordSet;
  writes: WordSet;
  live: WordSet;
  enclosingLoops: Loop[];
  loop: Loop | null;
  isStale: boolean;
  knownAtStart: Knowledge | null;
  heldAtEnd: Set<number> | null;
  formsAtStart: Uint8Array | null;
  dirtyAtStart: Uint8Array | null;
}

export interface Routine {
  start: number;
  isMethodStart: boolean;
  localWords: number;
  frameBytes: number;
  wordCount: number;
  argumentWords: number;
  resultWords: number;
  needsLocalsForHandlers: boolean;
  size: number;
  blocks: Map<number, Block>;
  order: Block[];
}

export function established<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('used before it was worked out');
  return value;
}
