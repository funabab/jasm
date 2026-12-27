import { BAD, RET, RET2, THROW } from './opcodes.ts';
import { canLeave, forEachReadWord, forEachWrittenWord } from './operands.ts';
import type { Block, Instruction, Routine } from './routine.ts';
import { addWord, emptyWordSet, removeWord, type WordSet } from './word-set.ts';

export const everyWord = (routine: Routine): WordSet => emptyWordSet(routine.wordCount).fill(~0);

export function findLiveWords(routine: Routine): void {
  const { order } = routine;
  for (const block of order) {
    block.reads = emptyWordSet(routine.wordCount);
    block.writes = emptyWordSet(routine.wordCount);
    block.live = emptyWordSet(routine.wordCount);
    for (let i = block.code.length - 1; i >= 0; i--) stepBack(routine, block.code[i]!, block.reads, block.writes);
  }
  for (let isChanged = true; isChanged;) {
    isChanged = false;
    for (let i = order.length - 1; i >= 0; i--) if (updateLiveWords(routine, order[i]!)) isChanged = true;
  }
}

function updateLiveWords(routine: Routine, block: Block): boolean {
  const { reads, writes, live } = block;
  const after = liveAfter(routine, block);
  let isChanged = false;
  for (let i = 0; i < live.length; i++) {
    const bits = reads[i]! | (after[i]! & ~writes[i]!);
    if (bits !== (live[i]! | 0)) {
      live[i] = bits;
      isChanged = true;
    }
  }
  return isChanged;
}

export function liveAfter(routine: Routine, { code, targets }: Block): WordSet {
  if (!targets.length && !leavesNothingBehind(code.at(-1)!.op)) return everyWord(routine);
  const live = emptyWordSet(routine.wordCount);
  for (const target of targets) {
    const next = routine.blocks.get(target)?.live ?? everyWord(routine);
    for (let i = 0; i < live.length; i++) live[i]! |= next[i]!;
  }
  return live;
}

const leavesNothingBehind = (op: number) => (op >= RET && op <= RET2) || op === THROW || op === BAD;

export function stepBack(routine: Routine, instruction: Instruction, live: WordSet, written?: WordSet): void {
  forEachWrittenWord(instruction, (word) => {
    removeWord(live, word);
    if (written) addWord(written, word);
  });
  forEachReadWord(instruction, (word) => addWord(live, word));
  if (routine.needsLocalsForHandlers && canLeave(instruction.op))
    for (let word = 0; word < routine.localWords; word++) addWord(live, word);
}
