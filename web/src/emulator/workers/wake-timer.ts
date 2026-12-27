const SHORTEST_RELIABLE_TIMEOUT_MS = 4;

export class WakeTimer {
  sleepMs = 0;
  private readonly wake: () => void;
  private readonly immediate = new MessageChannel();
  private wakeAtOnce: (() => void) | undefined;
  private lastPlan = 0;

  constructor(wake: () => void) {
    this.wake = wake;
    this.immediate.port1.onmessage = () => this.wakeAtOnce?.();
  }

  wakeNow(): void {
    this.sleepMs = 0;
    this.wakeAtOnce = this.plan();
    this.immediate.port2.postMessage(0);
  }

  wakeAfter(ms: number, isPageHidden: boolean): void {
    this.sleepMs = ms;
    const wake = this.plan();
    if (ms >= SHORTEST_RELIABLE_TIMEOUT_MS) setTimeout(wake, ms);
    else if ('requestAnimationFrame' in self && !isPageHidden) requestAnimationFrame(wake);
    else setTimeout(wake, SHORTEST_RELIABLE_TIMEOUT_MS);
  }

  cancel(): void {
    this.lastPlan++;
  }

  private plan() {
    const plan = ++this.lastPlan;
    return () => {
      if (plan === this.lastPlan) this.wake();
    };
  }
}
