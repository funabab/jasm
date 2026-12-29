const SHORTEST_RELIABLE_TIMEOUT_MS = 4;
const LONGEST_WAIT_FOR_DISPLAY_MS = 20;

export class WakeTimer {
  private readonly wake: () => void;
  private readonly immediate = new MessageChannel();
  private wakeAtOnce: (() => void) | undefined;
  private lastPlan = 0;

  constructor(wake: () => void) {
    this.wake = wake;
    this.immediate.port1.onmessage = () => this.wakeAtOnce?.();
  }

  wakeNow(): void {
    this.wakeAtOnce = this.plan();
    this.immediate.port2.postMessage(0);
  }

  wakeAfter(ms: number, isPageHidden: boolean): void {
    const wake = this.plan();
    if (ms >= SHORTEST_RELIABLE_TIMEOUT_MS) setTimeout(wake, ms);
    else if ('requestAnimationFrame' in globalThis && !isPageHidden) {
      requestAnimationFrame(wake);
      setTimeout(wake, LONGEST_WAIT_FOR_DISPLAY_MS);
    } else setTimeout(wake, SHORTEST_RELIABLE_TIMEOUT_MS);
  }

  cancel(): void {
    this.lastPlan++;
  }

  close(): void {
    this.cancel();
    this.immediate.port1.close();
  }

  private plan() {
    const plan = ++this.lastPlan;
    return () => {
      if (plan !== this.lastPlan) return;
      this.lastPlan++;
      this.wake();
    };
  }
}
