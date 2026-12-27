import type { Bytes } from '../../shared/bytes.ts';
import {
  MAX_TURNS_PER_STEP,
  MIN_STEP_MS,
  OPENING_START_TIME,
  TAP_MS,
  WORK_PER_TURN,
} from '../discovery/game-opening.ts';
import type { KeyScript } from '../discovery/game-opening.ts';
import { Machine } from '../machine/machine.ts';
import type { Snapshot } from '../machine/snapshot.ts';

export const LOOK_INTERVAL_MS = 100;
const TAP_INTERVAL_MS = 300;
const WAITING_FOR_KEY_MS = 2000;

type NotedKey = [at: number, key: number | string];
export interface Checkpoint {
  snapshot: Snapshot;
  now: number;
  notedKeys: NotedKey[];
  lastKeyAt: number;
}
export type RunResult = 'over' | 'stop' | 'time';

export class PreviewRun {
  machine: Machine;
  now = 0;
  notedKeys: NotedKey[] = [];
  lastKeyAt = -Infinity;
  ending: [hasEnded: boolean, fault: string] = [false, ''];
  private pendingKeys: [at: number, code: number, isDown: boolean][] = [];
  private readonly pixels: Bytes;

  constructor(machine: Machine) {
    this.machine = machine;
    this.pixels = new Uint8Array(machine.pictureBytes);
  }

  tap(codes: number[], isNoted = true): void {
    for (const [i, code] of codes.entries()) {
      const at = this.now + i * TAP_INTERVAL_MS;
      this.pendingKeys.push([at, code, true], [at + TAP_MS, code, false]);
      if (isNoted) this.notedKeys.push([at, code]);
      this.lastKeyAt = at;
    }
    this.sortPendingKeys();
  }

  playNoted({ keys = '', until }: KeyScript): void {
    const heldKeys = new Set<number>();
    for (const word of keys.split(' ').filter(Boolean)) {
      const [time = '', key = ''] = word.split(':');
      const at = +time;
      const code = +key.replace(/^[du]/, '');
      if (key.startsWith('u')) {
        if (!heldKeys.delete(code)) continue;
        this.pendingKeys.push([at, code, false]);
        this.notedKeys.push([at, key]);
        continue;
      }
      if (at > until - TAP_INTERVAL_MS) continue;
      this.pendingKeys.push([at, code, true]);
      this.notedKeys.push([at, key]);
      this.lastKeyAt = at;
      if (key.startsWith('d')) heldKeys.add(code);
      else this.pendingKeys.push([at + TAP_MS, code, false]);
    }
    this.sortPendingKeys();
    this.advance(until);
    if (this.pendingKeys.length) this.advance(LOOK_INTERVAL_MS);
  }

  private sortPendingKeys() {
    this.pendingKeys.sort(([a], [b]) => a - b);
  }

  advance(ms: number, shouldStop?: () => boolean): RunResult {
    const { machine } = this;
    const end = this.now + ms;
    let nextLook = this.now + LOOK_INTERVAL_MS;
    while (this.now < end) {
      for (let event; (event = this.pendingKeys[0]) && event[0] <= this.now;) {
        this.pendingKeys.shift();
        machine.key(event[1], event[2]);
      }
      let idleMs = 0;
      for (let turn = 0; turn < MAX_TURNS_PER_STEP && idleMs <= 0; turn++)
        idleMs = machine.advance(OPENING_START_TIME + this.now, WORK_PER_TURN);
      const stepMs = idleMs > WAITING_FOR_KEY_MS ? LOOK_INTERVAL_MS : Math.max(MIN_STEP_MS, idleMs);
      this.now = Math.min(this.pendingKeys[0]?.[0] ?? Infinity, this.now + stepMs);
      machine.audio();
      if (this.now < nextLook) continue;
      nextLook = this.now + LOOK_INTERVAL_MS;
      const { hasEnded, fault } = machine;
      if (hasEnded || fault) {
        this.ending = [hasEnded, fault];
        return 'over';
      }
      if (shouldStop?.()) return 'stop';
    }
    return 'time';
  }

  screen(): Bytes {
    return this.machine.pixels(this.pixels);
  }

  checkpoint(): Checkpoint {
    const { now, lastKeyAt } = this;
    return { snapshot: this.machine.snapshot(), now, notedKeys: this.notedKeys.slice(), lastKeyAt };
  }

  returnTo(point: Checkpoint): void {
    this.machine = Machine.restore(point.snapshot);
    this.now = point.now;
    this.notedKeys = point.notedKeys.slice();
    this.lastKeyAt = point.lastKeyAt;
    this.pendingKeys = [];
  }
}
