const FIRST_TURN_MS = 16;
const LONGEST_CATCH_UP_MS = 80;

export class TurnClock {
  private playedUntil: number | undefined;
  private plannedSleepMs = 0;

  msToPlay(now: number): number {
    if (this.playedUntil === undefined) return FIRST_TURN_MS;
    return Math.min(now - this.playedUntil, this.plannedSleepMs + LONGEST_CATCH_UP_MS);
  }

  endTurn({ startedAt, missedMs, sleepMs }: { startedAt: number; missedMs: number; sleepMs: number }): void {
    this.playedUntil = startedAt - missedMs;
    this.plannedSleepMs = sleepMs;
  }

  restart(): void {
    this.playedUntil = undefined;
  }
}
