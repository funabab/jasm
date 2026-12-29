import { MachineCopy } from '../machine/machine-copy.ts';
import type { CoreSource } from '../machine/machine.ts';
import type { Snapshot } from '../machine/snapshot.ts';
import { findLetterTable, LETTERS_ON_KEYS } from './letter-table.ts';
import type { LetterRun } from './letter-table.ts';
import { advance, CLEAR_KEY, DEFAULT_WAIT_MS, KEY_2, pressKey } from './letter-writer.ts';
import type { PressSpeed, TypingHabits } from './letter-writer.ts';

interface GameCopy {
  machine: MachineCopy;
  clock: number;
}
interface TrialStep {
  run(copy: GameCopy): Generator<void, void>;
  comparesPictures?: boolean;
  stopsOnDifference?: boolean;
}
type ChangedLetter = [address: number, character: number];
type TableLetter = [key: number, place: number];
interface TypingTrial {
  runsOfKey: (key: number) => LetterRun[];
  speed: PressSpeed;
  otherKeyWaitMs?: number;
  sameKeyWaitMs?: number;
  startsAfterMs?: number;
}

const LETTER_TAKEN_MS = 2600;
const WAIT_RESERVE = 1.2;
const OTHER_KEY_WAITS_MS = [0, 150, 400, 800];
const SAME_KEY_WAITS_MS = [350, 600, 900, 1200, 1600];
const START_OFFSETS_MS = [29, 58, 87];
const PRESSES_BEFORE_LETTER = [0, 1, 2];
const ERASE_KEYS = [CLEAR_KEY, 35, 42, -11, -6, -7];
const LETTER_K = 75;
const LETTER_W = 87;
const SMALL_LETTER_BIT = 32;
const A: TableLetter = [0, 0];
const C: TableLetter = [0, 2];
const D: TableLetter = [1, 0];

const press = (key: number, times: number, speed: PressSpeed): TrialStep => ({
  *run(copy) {
    copy.clock = yield* pressKey(copy.machine, copy.clock, key, times, speed);
  },
});

const wait = (ms: number, comparison: Omit<TrialStep, 'run'> = {}): TrialStep => ({
  *run(copy) {
    copy.clock = yield* advance(copy.machine, copy.clock, ms);
  },
  ...comparison,
});

const waitUntilTaken = wait(LETTER_TAKEN_MS, { comparesPictures: true });

function showSamePicture(a: MachineCopy, b: MachineCopy): boolean {
  const pixels = new Uint32Array(a.pixels().buffer);
  const others = new Uint32Array(b.pixels().buffer);
  let i = 0;
  while (i < pixels.length && pixels[i] === others[i]) i++;
  return i >= pixels.length;
}

function placeOfDigit(runs: LetterRun[], digit: number): number | null {
  const run = runs.find(({ before, after }) => before === digit || after === digit);
  if (!run) return null;
  return run.before === digit ? -1 : run.length;
}

const replaceLetter = (runs: LetterRun[], place: number): ChangedLetter[] => {
  const replacement = place ? LETTER_K : LETTER_W;
  return runs.map((run) => [run.at + place, replacement | (run.isSmall ? SMALL_LETTER_BIT : 0)]);
};

export class LetterTyping {
  pressesBeforeLetter: number | null = null;
  eraseKey: number | null = null;
  otherKeyWaitMs = 0;
  sameKeyWaitMs = DEFAULT_WAIT_MS;
  isLearning = false;
  private readonly copies: MachineCopy[] = [];
  private readonly core: CoreSource;
  private original: { snapshot: Snapshot; clock: number } | null = null;
  private table: LetterRun[][] | null = null;
  private speed: PressSpeed = 'quick';
  private startsWithCapitals = true;
  private tookLetters = false;

  constructor(core: CoreSource) {
    this.core = core;
  }

  *look(snapshot: Snapshot, clock: number): Generator<void, boolean> {
    this.original = { snapshot, clock };
    this.table = findLetterTable(snapshot);
    const lettersOfKey2 = this.table?.[0];
    this.tookLetters = lettersOfKey2 ? yield* this.takesLetters(lettersOfKey2) : false;
    this.original = null;
    return this.tookLetters;
  }

  private *takesLetters(lettersOfKey2: LetterRun[]): Generator<void, boolean> {
    yield;
    const allReplaced = [0, 1, 2].flatMap((place) => replaceLetter(lettersOfKey2, place));
    const compare = { comparesPictures: true, stopsOnDifference: true };
    const pressTwice = [
      press(KEY_2, 1, this.speed),
      wait(100, compare),
      press(KEY_2, 1, this.speed),
      wait(100, compare),
      wait(DEFAULT_WAIT_MS, compare),
    ];
    let showsLetter = (yield* this.compareCopies(allReplaced, pressTwice)).some(Boolean);
    const nameMayBeFull = !showsLetter && this.tookLetters;
    if (nameMayBeFull && this.eraseKey) {
      const eraseFirst = [press(this.eraseKey, 1, this.speed), ...pressTwice];
      showsLetter = (yield* this.compareCopies(allReplaced, eraseFirst)).some(Boolean);
    }
    if (!showsLetter || this.pressesBeforeLetter !== null) return showsLetter;
    this.isLearning = true;
    yield* this.learnToType();
    this.isLearning = false;
    return this.pressesBeforeLetter !== null;
  }

  private *compareCopies(changes: ChangedLetter[], steps: TrialStep[]): Generator<void, boolean[]> {
    const unchanged = this.copyGame(0);
    yield;
    const changed = this.copyGame(1, changes);
    const differences: boolean[] = [];
    for (const step of steps) {
      yield* step.run(unchanged);
      yield* step.run(changed);
      if (!step.comparesPictures) continue;
      const isDifferent = !showSamePicture(unchanged.machine, changed.machine);
      differences.push(isDifferent);
      if (isDifferent && step.stopsOnDifference) break;
    }
    return differences;
  }

  private copyGame(index: number, changes: ChangedLetter[] = []): GameCopy {
    if (!this.original) throw new Error('no machine to copy');
    const { snapshot, clock } = this.original;
    const existing = this.copies[index];
    const machine = existing?.become(snapshot) ? existing : new MachineCopy(this.core, snapshot);
    this.copies[index] = machine;
    const characters = new Uint16Array(machine.memory);
    for (const [address, character] of changes) characters[address] = character;
    return { machine, clock };
  }

  private runsInCase(isSmall: boolean): (key: number) => LetterRun[] {
    return (key) => this.table?.[key]?.filter((run) => run.isSmall === isSmall) ?? [];
  }

  private *learnToType(): Generator<void, void> {
    yield* this.learnFirstLetter();
    if (this.pressesBeforeLetter === null) return;
    const runsOfKey = this.runsInCase(!this.startsWithCapitals);
    const { speed } = this;
    if (!(yield* this.leavesLetters([C, D], { runsOfKey, speed, otherKeyWaitMs: DEFAULT_WAIT_MS }))) {
      this.pressesBeforeLetter = null;
      return;
    }
    if (speed === 'quick' && !(yield* this.countsQuickPresses(runsOfKey))) this.speed = 'slow';
    yield* this.learnWaits(runsOfKey);
    yield* this.learnEraseKey(runsOfKey);
  }

  private *learnFirstLetter(): Generator<void, void> {
    for (const speed of ['quick', 'slow'] as const)
      for (const pressesBefore of PRESSES_BEFORE_LETTER)
        for (const isSmall of [false, true]) {
          const runs = this.runsInCase(isSmall)(0);
          if (!runs.length) continue;
          yield;
          const steps = [press(KEY_2, pressesBefore + 1, speed), waitUntilTaken];
          const [showsFirstLetter] = yield* this.compareCopies(replaceLetter(runs, 0), steps);
          if (!showsFirstLetter) continue;
          this.pressesBeforeLetter = pressesBefore;
          this.startsWithCapitals = !isSmall;
          this.speed = speed;
          return;
        }
  }

  private *countsQuickPresses(runsOfKey: TypingTrial['runsOfKey']): Generator<void, boolean> {
    for (const startsAfterMs of START_OFFSETS_MS)
      if (!(yield* this.leavesLetters([C], { runsOfKey, speed: 'quick', startsAfterMs }))) return false;
    return true;
  }

  private *learnWaits(runsOfKey: TypingTrial['runsOfKey']): Generator<void, void> {
    const { speed } = this;
    this.otherKeyWaitMs = DEFAULT_WAIT_MS;
    for (const otherKeyWaitMs of OTHER_KEY_WAITS_MS)
      if (yield* this.leavesLetters([C, D], { runsOfKey, speed, otherKeyWaitMs })) {
        this.otherKeyWaitMs = Math.round(otherKeyWaitMs * WAIT_RESERVE);
        break;
      }
    this.sameKeyWaitMs = LETTER_TAKEN_MS;
    for (const sameKeyWaitMs of SAME_KEY_WAITS_MS)
      if (yield* this.leavesLetters([C, A], { runsOfKey, speed, sameKeyWaitMs })) {
        this.sameKeyWaitMs = Math.round(sameKeyWaitMs * WAIT_RESERVE);
        break;
      }
  }

  private *learnEraseKey(runsOfKey: TypingTrial['runsOfKey']): Generator<void, void> {
    const firstLetters = [...runsOfKey(0), ...this.runsInCase(this.startsWithCapitals)(0)];
    const changes = replaceLetter(firstLetters, 0);
    const typeFirstLetter = [press(KEY_2, (this.pressesBeforeLetter ?? 0) + 1, this.speed), waitUntilTaken];
    for (const eraseKey of ERASE_KEYS) {
      yield;
      const [wasTyped, isStillThere, isTypedAgain] = yield* this.compareCopies(changes, [
        ...typeFirstLetter,
        press(eraseKey, 1, this.speed),
        wait(300, { comparesPictures: true }),
        ...typeFirstLetter,
      ]);
      if (wasTyped && !isStillThere && isTypedAgain) {
        this.eraseKey = eraseKey;
        return;
      }
    }
  }

  private *leavesLetters(
    letters: TableLetter[],
    { runsOfKey, speed, otherKeyWaitMs = 0, sameKeyWaitMs = 0, startsAfterMs }: TypingTrial,
  ): Generator<void, boolean> {
    const steps = startsAfterMs ? [wait(startsAfterMs)] : [];
    let lastKey: number | null = null;
    for (const [key, place] of letters) {
      if (lastKey !== null) steps.push(wait(key === lastKey ? sameKeyWaitMs : otherKeyWaitMs));
      steps.push(press(KEY_2 + key, (this.pressesBeforeLetter ?? 0) + 1 + place, speed));
      lastKey = key;
    }
    steps.push(waitUntilTaken);
    for (const [key, place] of letters) {
      const [isShown] = yield* this.compareCopies(replaceLetter(runsOfKey(key), place), steps);
      if (!isShown) return false;
      yield;
    }
    return true;
  }

  get habits(): TypingHabits {
    const { pressesBeforeLetter, eraseKey, otherKeyWaitMs, sameKeyWaitMs, speed, startsWithCapitals } = this;
    const digitPlaces = LETTERS_ON_KEYS.map((_, key) =>
      placeOfDigit(this.runsInCase(!startsWithCapitals)(key), KEY_2 + key),
    );
    return {
      pressesBeforeLetter: pressesBeforeLetter ?? 0,
      eraseKey: eraseKey ?? CLEAR_KEY,
      otherKeyWaitMs,
      sameKeyWaitMs,
      speed,
      digitPlaces,
    };
  }
}
