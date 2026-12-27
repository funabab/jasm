import { BACK_TO_LOOP_HEAD, directionOf, FORWARD } from './control-flow.ts';
import { GUEST_BYTES } from './guest-layout.ts';
import * as Op from './opcodes.ts';
import { forEachWrittenWord } from './operands.ts';
import {
  established,
  NO_VALUE,
  type Block,
  type Instruction,
  type Knowledge,
  type Loop,
  type Routine,
} from './routine.ts';
import { hasWord } from './word-set.ts';

export const FRAME_WORD = 0;
export const STATIC = 1;
export const STATIC_PAIR = 2;
export const FIELD = 3;
export const FIELD_PAIR = 4;
export const LENGTH = 5;
export const GOOD_INDEX = 6;

const MOST_READ_AHEAD = 12;
const MOST_ROUNDS = 5;

export interface Value {
  type: number;
  base: number;
  offset: number;
  local: number;
  dependsOnWords: number[];
  dependsOnPlaces: number[];
}

const placeOfField = (offset: number) => -1 - offset;

const copyKnowledge = ({ copyOf, held, nonNull }: Knowledge): Knowledge => ({
  copyOf: copyOf.slice(),
  held: new Set(held),
  nonNull: new Set(nonNull),
});

export class KnownValues {
  readonly values: Value[] = [];
  readonly #routine: Routine;
  readonly #wordCount: number;
  readonly #numbers = new Map<number, number>();
  readonly #isDependedOn: Uint8Array;
  #hasNewReadAhead = false;
  #mayReadAhead = true;

  constructor(routine: Routine) {
    this.#routine = routine;
    this.#wordCount = routine.wordCount;
    this.#isDependedOn = new Uint8Array(this.#wordCount);
    for (let word = 0; word < this.#wordCount; word++)
      this.values.push({
        type: FRAME_WORD,
        base: word,
        offset: 0,
        local: 0,
        dependsOnWords: [word],
        dependsOnPlaces: [],
      });
  }

  find(): void {
    for (const block of this.#routine.order) if (block.isLoopHead) this.#describeLoop(block);
    for (let round = 1; ; round++) {
      this.#hasNewReadAhead = false;
      this.#followAllPaths();
      if (!this.#hasNewReadAhead) break;
      this.#mayReadAhead = round < MOST_ROUNDS;
    }
  }

  #describeLoop(head: Block): void {
    const loop: Loop = {
      changedWords: new Set(),
      changedPlaces: new Set(),
      hasCalls: false,
      readAhead: new Set(),
      liveAtHead: head.live,
    };
    head.loop = loop;
    for (const block of blocksOfLoop(head)) {
      block.enclosingLoops.push(loop);
      for (const instruction of block.code) this.#noteChanges(instruction, loop);
    }
  }

  #noteChanges(instruction: Instruction, loop: Loop): void {
    const { op, a, c, immediate } = instruction;
    forEachWrittenWord(instruction, (word) => loop.changedWords.add(word));
    if (op === Op.PUTS || op === Op.PUTS2) loop.changedPlaces.add(immediate);
    else if (op === Op.PUT || op === Op.PUT2) loop.changedPlaces.add(placeOfField(c));
    else if (op >= Op.CALL && op <= Op.CALLI) {
      loop.hasCalls = true;
      for (let word = a; word < this.#wordCount; word++) loop.changedWords.add(word);
    } else if (op === Op.NATIVE) loop.hasCalls = true;
  }

  #followAllPaths(): void {
    const { order } = this.#routine;
    for (const block of order) {
      block.knownAtStart = null;
      block.isStale = false;
    }
    const copyOf = Int32Array.from({ length: this.#wordCount }, (_, word) => word);
    this.#arrive(order[0]!, { copyOf, held: new Set(), nonNull: new Set() }, FORWARD);
    for (let isChanged = true; isChanged;) {
      isChanged = false;
      for (const block of order) if (block.isStale && this.#followBlock(block)) isChanged = true;
    }
  }

  #followBlock(block: Block): boolean {
    let isNews = false;
    block.isStale = false;
    const known = copyKnowledge(established(block.knownAtStart));
    for (const instruction of block.code) this.#follow(instruction, known, block);
    block.heldAtEnd = known.held;
    for (const target of block.targets) {
      const next = this.#routine.blocks.get(target);
      const direction = next && directionOf(block, next);
      if (next && direction && this.#arrive(next, known, direction)) isNews = true;
    }
    return isNews;
  }

  #arrive(block: Block, known: Knowledge, direction: number): boolean {
    const readAhead = block.loop && direction === FORWARD ? block.loop.readAhead : null;
    const before = block.knownAtStart;
    if (!before) {
      block.isStale = true;
      block.knownAtStart = copyKnowledge(known);
      if (readAhead) for (const value of readAhead) block.knownAtStart.held.add(value);
      return true;
    }
    let isNews = false;
    for (let word = 0; word < this.#wordCount; word++)
      if (before.copyOf[word] !== known.copyOf[word] && before.copyOf[word] !== word) {
        before.copyOf[word] = word;
        isNews = true;
      }
    for (const value of before.held)
      if (!known.held.has(value) && !readAhead?.has(value)) {
        before.held.delete(value);
        isNews = true;
      }
    for (const value of before.nonNull)
      if (!known.nonNull.has(value)) {
        before.nonNull.delete(value);
        isNews = true;
      }
    if (isNews) block.isStale = true;
    return isNews;
  }

  #follow(instruction: Instruction, known: Knowledge, block: Block): void {
    const { op, a, b, c, immediate } = instruction;
    const { copyOf, held, nonNull } = known;
    const read = (value: number) => {
      instruction.value = value;
      instruction.isValueHeld = held.has(value);
      if (!instruction.isValueHeld) {
        this.#readAheadOfLoop(value, block);
        held.add(value);
      }
    };
    const markNonNull = (value: number) => {
      nonNull.add(value);
      if (value < this.#wordCount) this.#isDependedOn[value] = 1;
    };
    const checkNonNull = (word: number) => {
      instruction.isChecked = nonNull.has(copyOf[word]!);
      if (!instruction.isChecked) markNonNull(copyOf[word]!);
    };
    if (op === Op.MOV) this.#assign(known, a, copyOf[b]);
    else if (op === Op.GETS || op === Op.GETS2) {
      read(this.#numberOf(op === Op.GETS ? STATIC : STATIC_PAIR, 0, immediate));
      this.#assign(known, a, op === Op.GETS ? instruction.value : NO_VALUE);
      if (op === Op.GETS2) this.#assign(known, a + 1);
    } else if (op === Op.GET || op === Op.GET2) {
      checkNonNull(b);
      read(this.#numberOf(op === Op.GET ? FIELD : FIELD_PAIR, copyOf[b]!, c));
      this.#assign(known, a, op === Op.GET ? instruction.value : NO_VALUE);
      if (op === Op.GET2) this.#assign(known, a + 1);
    } else if (op === Op.LEN) {
      checkNonNull(b);
      read(this.#numberOf(LENGTH, copyOf[b]!, 0));
      this.#assign(known, a, instruction.value);
    } else if (op === Op.PUTS || op === Op.PUTS2) {
      instruction.value = this.#numberOf(op === Op.PUTS ? STATIC : STATIC_PAIR, 0, immediate);
      this.#forget(known, (value) => value.dependsOnPlaces.includes(immediate));
      held.add(instruction.value);
    } else if (op === Op.PUT || op === Op.PUT2) {
      checkNonNull(b);
      const place = placeOfField(c);
      const object = copyOf[b]!;
      instruction.value = this.values[object]!.dependsOnPlaces.includes(place)
        ? NO_VALUE
        : this.#numberOf(op === Op.PUT ? FIELD : FIELD_PAIR, object, c);
      this.#forget(known, (value) => value.dependsOnPlaces.includes(place));
      if (instruction.value !== NO_VALUE) held.add(instruction.value);
    } else if (op >= Op.LD8 && op <= Op.STA) {
      const array = copyOf[b]!;
      const index = this.#numberOf(GOOD_INDEX, array, copyOf[c]!);
      instruction.isChecked = held.has(index);
      held.add(index);
      markNonNull(array);
      if (!instruction.isChecked) read(this.#numberOf(LENGTH, array, 0));
      if (op <= Op.LD64) {
        this.#assign(known, a);
        if (op === Op.LD64) this.#assign(known, a + 1);
      }
    } else if (op >= Op.CALL && op <= Op.CALLI) {
      if (op !== Op.CALL) checkNonNull(a);
      this.#forget(
        known,
        (value) => value.dependsOnPlaces.length > 0 || value.dependsOnWords.some((word) => word >= a),
      );
      for (let word = a; word < this.#wordCount; word++) copyOf[word] = word;
    } else if (op === Op.NATIVE) {
      held.clear();
      nonNull.clear();
      for (let word = 0; word < this.#wordCount; word++) copyOf[word] = word;
    } else {
      forEachWrittenWord(instruction, (word) => this.#assign(known, word));
      if (op === Op.NEW || op === Op.NEWA) markNonNull(a);
    }
  }

  #numberOf(type: number, base: number, offset: number): number {
    const name = (base * GUEST_BYTES + offset) * 8 + type;
    const existing = this.#numbers.get(name);
    if (existing !== undefined) return existing;
    const number = this.values.length;
    this.#numbers.set(name, number);
    const parents = type < FIELD ? [] : [this.values[base]!];
    if (type === GOOD_INDEX) parents.push(this.values[offset]!);
    const dependsOnWords = parents.flatMap((parent) => parent.dependsOnWords);
    const dependsOnPlaces = parents.flatMap((parent) => parent.dependsOnPlaces);
    if (type < FIELD) dependsOnPlaces.push(offset);
    else if (type < LENGTH) dependsOnPlaces.push(placeOfField(offset));
    for (const word of dependsOnWords) this.#isDependedOn[word] = 1;
    this.values.push({ type, base, offset, local: 0, dependsOnWords, dependsOnPlaces });
    return number;
  }

  #assign(known: Knowledge, word: number, value = NO_VALUE): void {
    const { copyOf, held } = known;
    if (value === copyOf[word]) return;
    if (this.#isDependedOn[word]) this.#forget(known, ({ dependsOnWords }) => dependsOnWords.includes(word));
    const isWord = value !== NO_VALUE && value < this.#wordCount;
    if (isWord) this.#isDependedOn[value] = 1;
    const isUsable = isWord ? !this.values[value]!.dependsOnWords.includes(word) : held.has(value);
    copyOf[word] = isUsable ? value : word;
  }

  #forget({ copyOf, held, nonNull }: Knowledge, isGone: (value: Value) => boolean): void {
    for (const value of held) if (isGone(this.values[value]!)) held.delete(value);
    for (const value of nonNull) if (isGone(this.values[value]!)) nonNull.delete(value);
    for (let word = 0; word < this.#wordCount; word++)
      if (copyOf[word] !== word && isGone(this.values[copyOf[word]!]!)) copyOf[word] = word;
  }

  #readAheadOfLoop(number: number, block: Block): void {
    if (!this.#mayReadAhead) return;
    const outermost = block.enclosingLoops.find((loop) => isUnchangedIn(loop, this.values[number]!));
    if (outermost) this.#addReadAhead(outermost, number);
  }

  #addReadAhead(loop: Loop, number: number): void {
    const { type, base } = this.values[number]!;
    if (type === FRAME_WORD || loop.readAhead.has(number)) return;
    if (type >= FIELD) this.#addReadAhead(loop, base);
    loop.readAhead.add(number);
    this.#hasNewReadAhead = true;
  }
}

const isUnchangedIn = (loop: Loop, { dependsOnWords, dependsOnPlaces }: Value) =>
  loop.readAhead.size < MOST_READ_AHEAD &&
  dependsOnWords.every((word) => !loop.changedWords.has(word) && hasWord(loop.liveAtHead, word)) &&
  !dependsOnPlaces.some((place) => loop.hasCalls || loop.changedPlaces.has(place));

function blocksOfLoop(head: Block): Set<Block> {
  const blocks = new Set([head]);
  const waiting = head.predecessors.filter((block) => directionOf(block, head) === BACK_TO_LOOP_HEAD);
  for (let block = waiting.pop(); block; block = waiting.pop())
    if (!blocks.has(block)) {
      blocks.add(block);
      waiting.push(...block.predecessors);
    }
  return blocks;
}
