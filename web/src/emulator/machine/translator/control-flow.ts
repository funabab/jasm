import { established, type Block, type Routine } from './routine.ts';

export const FORWARD = 1;
export const BACK_TO_LOOP_HEAD = -1;
export const INTO_LOOP_MIDDLE = 0;

export function directionOf(from: Block, to: Block): number {
  if (to.position > from.position) return FORWARD;
  while (from.position > to.position) from = established(from.dominator);
  return from === to ? BACK_TO_LOOP_HEAD : INTO_LOOP_MIDDLE;
}

export function orderBlocks(routine: Routine): void {
  const { blocks } = routine;
  const order = (routine.order = reversePostorder(blocks, established(blocks.get(routine.start))));
  order.forEach((block, position) => {
    block.position = position;
  });
  for (const block of order) for (const target of block.targets) blocks.get(target)?.predecessors.push(block);
  findDominators(order);
  for (const block of order)
    for (const target of block.targets) {
      const next = blocks.get(target);
      if (!next) continue;
      const direction = directionOf(block, next);
      if (direction === FORWARD) next.forwardEntries++;
      else if (direction === BACK_TO_LOOP_HEAD) next.isLoopHead = true;
    }
}

function reversePostorder(blocks: Map<number, Block>, first: Block): Block[] {
  const order: Block[] = [];
  const seen = new Set([first]);
  const path = [{ block: first, nextTarget: 0 }];
  for (let step = path.at(-1); step; step = path.at(-1)) {
    const { block } = step;
    if (step.nextTarget < block.targets.length) {
      const target = blocks.get(block.targets[step.nextTarget++]!);
      if (target && !seen.has(target)) {
        seen.add(target);
        path.push({ block: target, nextTarget: 0 });
      }
    } else {
      order.push(block);
      path.pop();
    }
  }
  return order.reverse();
}

function findDominators(order: Block[]): void {
  const first = order[0]!;
  first.dominator = first;
  for (let isChanged = true; isChanged;) {
    isChanged = false;
    for (const block of order) {
      if (block === first) continue;
      const dominator = commonDominator(block.predecessors);
      if (dominator !== block.dominator) {
        block.dominator = dominator;
        isChanged = true;
      }
    }
  }
  for (const block of order) if (block !== first) established(block.dominator).dominated.push(block);
}

function commonDominator(blocks: Block[]): Block | null {
  let common: Block | null = null;
  for (let block of blocks) {
    if (!block.dominator) continue;
    common ??= block;
    while (common !== block)
      if (common.position > block.position) common = established(common.dominator);
      else block = established(block.dominator);
  }
  return common;
}
