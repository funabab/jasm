import type { Machine } from '../machine/machine.ts';

export const WORK_PER_PHONE_MS = 20000;
const MIN_PORTION = 50;
const MAX_PORTION = 20000;
const FAST_PORTION_MS = 0.6;
const SLOW_PORTION_MS = 2;
const CPU_SHARE_FOR_BASIC_WORK = 0.8;
const CPU_SHARE_FOR_EXTRA_WORK = 0.1;
const CPU_SHARE_AT_FULL_POWER = 0.95;
const MAX_TURN_MS = 12;
const MAX_CLOCK_STEP_MS = 5;

export class WorkPacer {
  workDone = 0;
  private portion = MIN_PORTION;

  runUntil(
    machine: Pick<Machine, 'advance'>,
    {
      from,
      until,
      startedAt,
      speed,
      mayUseFullCpu,
    }: {
      from: number;
      until: number;
      startedAt: number;
      speed: number;
      mayUseFullCpu: boolean;
    },
  ): { clock: number; idleMs: number; isLate: boolean } {
    const extraShare = mayUseFullCpu ? CPU_SHARE_AT_FULL_POWER : CPU_SHARE_FOR_EXTRA_WORK;
    let clock = from;
    let now = startedAt;
    for (;;) {
      let idleMs: number;
      let work = 0;
      let cpuShare: number;
      do {
        idleMs = machine.advance(clock, this.portion);
        work += this.portion;
        const portionStartedAt = now;
        now = performance.now();
        const portionMs = now - portionStartedAt;
        if (portionMs < FAST_PORTION_MS) this.portion = Math.min(this.portion * 2, MAX_PORTION);
        else if (portionMs > SLOW_PORTION_MS) this.portion = Math.max(this.portion >> 1, MIN_PORTION);
        cpuShare = work < WORK_PER_PHONE_MS ? CPU_SHARE_FOR_BASIC_WORK : extraShare;
      } while (idleMs <= 0 && now - startedAt < (cpuShare * (clock + 1 - from)) / speed);
      this.workDone += work;
      const realClock = from + (now - startedAt) * speed;
      const nextClock =
        idleMs > 0 ? clock + idleMs : Math.max(clock + 1, Math.min(realClock, clock + MAX_CLOCK_STEP_MS));
      if (nextClock >= until) return { clock: until, idleMs: nextClock - until, isLate: false };
      clock = nextClock;
      if (now - startedAt > MAX_TURN_MS) return { clock, idleMs: 0, isLate: true };
    }
  }
}
