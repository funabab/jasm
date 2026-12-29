import { startLetterWorker } from '../files/letter-file.ts';
import { loadedCore } from '../machine/machine.ts';
import type { Machine } from '../machine/machine.ts';
import type { LetterAnswer, LetterJob } from '../messages.ts';
import { hasLetterTable } from '../player/letter-table.ts';
import { LetterWriter } from '../player/letter-writer.ts';
import { sendToPage } from './page-messages.ts';

const QUIET_MS_BEFORE_CHECK = 450;
const RECHECK_MS_WHILE_ACTIVE = 1500;
const FIRST_RECHECK_MS = 400;
const LONGEST_RECHECK_MS = 12000;

export class LetterInput {
  private readonly writer = new LetterWriter();
  private helper: Worker | null = null;
  private isActive = false;
  private isChecking = false;
  private isLearning = false;
  private waitingCharacters: string[] = [];
  private readonly keysDown = new Set<number>();
  private lastInputAt = performance.now();
  private lastCheckAt = 0;
  private checksSinceInput = 0;
  private isClosed = false;
  private readonly onReady: () => void;

  constructor(jar: ArrayBuffer, onReady: () => void) {
    this.onReady = onReady;
    hasLetterTable(jar)
      .then((hasTable) => {
        if (hasTable && !this.isClosed) this.startHelper();
      })
      .catch(() => {});
  }

  private startHelper(): void {
    const helper = startLetterWorker();
    helper.onmessage = ({ data }: MessageEvent<LetterAnswer>) => this.hear(data);
    helper.onerror = (event) => {
      event.preventDefault?.();
      this.giveUp();
    };
    this.helper = helper;
    this.ask({ type: 'start', core: loadedCore() });
    sendToPage('letterTyping', { isAvailable: true, isActive: false });
  }

  private ask(job: LetterJob, transfer: Transferable[] = []): void {
    this.helper?.postMessage(job, transfer);
  }

  private hear(answer: LetterAnswer): void {
    if (!this.helper) return;
    if (answer.type === 'failed') this.giveUp();
    else if (answer.type === 'learning') this.isLearning = true;
    else this.finishCheck(answer);
  }

  private finishCheck({ takesLetters, habits }: Extract<LetterAnswer, { type: 'looked' }>): void {
    this.isChecking = this.isLearning = false;
    this.writer.habits = habits;
    if (takesLetters !== null) {
      this.lastCheckAt = performance.now();
      if (takesLetters !== this.isActive) {
        this.isActive = takesLetters;
        sendToPage('letterTyping', { isAvailable: true, isActive: takesLetters });
      }
    }
    if (this.waitingCharacters.length) this.onReady();
  }

  private giveUp(): void {
    if (!this.helper) return;
    this.close();
    sendToPage('letterTyping', { isAvailable: false, isActive: false });
  }

  noteKey(code: number, isDown: boolean): void {
    if (isDown) this.keysDown.add(code);
    else this.keysDown.delete(code);
    this.lastInputAt = performance.now();
    this.checksSinceInput = 0;
    if (this.isChecking) this.ask({ type: 'stop' });
  }

  type(character: string): void {
    if (!this.helper) return;
    this.waitingCharacters.push(character);
    this.onReady();
  }

  typeWaiting(machine: Machine, clock: number): number | null {
    if (!this.helper || this.isLearning) return null;
    for (let character; (character = this.waitingCharacters.shift());)
      clock = this.writer.type(machine, clock, character);
    this.lastInputAt = performance.now();
    this.checksSinceInput = 0;
    return clock;
  }

  checkWhenQuiet(machine: Machine, clock: number, now: number): void {
    if (!this.helper || this.isChecking || this.keysDown.size || machine.isTyping || machine.screenVersion) return;
    const recheckMs = this.isActive
      ? RECHECK_MS_WHILE_ACTIVE
      : Math.min(FIRST_RECHECK_MS * 2 ** this.checksSinceInput, LONGEST_RECHECK_MS);
    if (now - this.lastInputAt < QUIET_MS_BEFORE_CHECK || now - this.lastCheckAt < recheckMs) return;
    this.checksSinceInput++;
    this.isChecking = true;
    const snapshot = machine.snapshot();
    this.ask({ type: 'look', snapshot, clock }, [snapshot.memory.buffer]);
  }

  close(): void {
    this.isClosed = true;
    this.helper?.terminate();
    this.helper = null;
  }
}
