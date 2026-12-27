import type { GameStats } from '../messages.ts';
import type { PictureOutput } from './picture-output.ts';
import { WORK_PER_PHONE_MS } from './work-pacer.ts';
import type { WorkPacer } from './work-pacer.ts';

export class TurnStatistics {
  pictures = 0;
  private turns = 0;
  private busyMs = 0;
  private longestTurnMs = 0;

  addTurn(ms: number): void {
    this.turns++;
    this.busyMs += ms;
    this.longestTurnMs = Math.max(this.longestTurnMs, ms);
  }

  take(spanMs: number, clock: number, pacer: WorkPacer, output: PictureOutput | null): GameStats {
    const stats = {
      fps: (this.pictures * 1000) / spanMs,
      load: this.busyMs / spanMs,
      wakesPerSecond: (this.turns * 1000) / spanMs,
      worstSliceMs: this.longestTurnMs,
      workload: pacer.workDone / spanMs / WORK_PER_PHONE_MS,
      clock,
      upscaler: output?.upscaler ?? null,
      upscalerMs: output?.upscalerMs ?? 0,
    };
    this.pictures = this.turns = this.busyMs = this.longestTurnMs = pacer.workDone = 0;
    return stats;
  }
}
