import type { Machine } from '../machine/machine.ts';
import { hasLetterTable } from '../player/letter-table.ts';
import { LetterTyping } from '../player/letter-typing.ts';
import { sendToPage } from './page-messages.ts';

const QUIET_MS_BEFORE_CHECK = 450;
const RECHECK_MS_WHILE_ACTIVE = 1500;
const FIRST_RECHECK_MS = 400;
const LONGEST_RECHECK_MS = 12000;

export class LetterInput {
  private typing: LetterTyping | null = null;
  private isActive = false;
  private runningCheck: ReturnType<LetterTyping['look']> | null = null;
  private waitingCharacters: string[] = [];
  private readonly keysDown = new Set<number>();
  private lastInputAt = performance.now();
  private lastCheckAt = 0;
  private checksSinceInput = 0;
  private isClosed = false;
  private readonly onReady: () => void;

  constructor(jar: ArrayBuffer, onReady: () => void) {
    this.onReady = onReady;
    hasLetterTable(jar).then(
      (hasTable) => {
        if (!hasTable || this.isClosed) return;
        this.typing = new LetterTyping();
        sendToPage('letterTyping', { isAvailable: true, isActive: false });
      },
      () => {},
    );
  }

  noteKey(code: number, isDown: boolean): void {
    if (isDown) this.keysDown.add(code);
    else this.keysDown.delete(code);
    this.lastInputAt = performance.now();
    this.checksSinceInput = 0;
    if (!this.typing?.isLearning) this.runningCheck = null;
  }

  type(character: string): void {
    if (!this.typing) return;
    this.waitingCharacters.push(character);
    this.onReady();
  }

  typeWaiting(machine: Machine, clock: number): number | null {
    const { typing } = this;
    if (!typing || (this.runningCheck && typing.isLearning)) return null;
    for (let character; (character = this.waitingCharacters.shift());) clock = typing.type(machine, clock, character);
    this.lastInputAt = performance.now();
    this.checksSinceInput = 0;
    return clock;
  }

  checkWhenQuiet(machine: Machine, clock: number, now: number): void {
    if (!this.typing || this.runningCheck || this.keysDown.size || machine.isTyping || machine.screenVersion) return;
    const recheckMs = this.isActive
      ? RECHECK_MS_WHILE_ACTIVE
      : Math.min(FIRST_RECHECK_MS * 2 ** this.checksSinceInput, LONGEST_RECHECK_MS);
    if (now - this.lastInputAt < QUIET_MS_BEFORE_CHECK || now - this.lastCheckAt < recheckMs) return;
    this.checksSinceInput++;
    this.runningCheck = this.typing.look(machine, clock);
    this.continueCheck(this.runningCheck);
  }

  private continueCheck(check: ReturnType<LetterTyping['look']>) {
    if (this.runningCheck !== check) return;
    let step: IteratorResult<void, boolean>;
    try {
      step = check.next();
    } catch {
      this.runningCheck = this.typing = null;
      sendToPage('letterTyping', { isAvailable: false, isActive: false });
      return;
    }
    if (!step.done) {
      setTimeout(() => this.continueCheck(check));
      return;
    }
    this.runningCheck = null;
    this.lastCheckAt = performance.now();
    if (step.value !== this.isActive) {
      this.isActive = step.value;
      sendToPage('letterTyping', { isAvailable: true, isActive: this.isActive });
    }
    if (this.waitingCharacters.length) this.onReady();
  }

  close(): void {
    this.isClosed = true;
    this.typing?.close();
    this.typing = this.runningCheck = null;
  }
}
