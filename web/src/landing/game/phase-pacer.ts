import type { ShowcasePhase } from '../../emulator/discovery/showcase.ts';

const FAILURE_SHOWN_MS = 1600;

export function createPhasePacer(show: (phase: ShowcasePhase) => void): (phase: ShowcasePhase) => void {
  let latest: ShowcasePhase | null = null;
  let frameRequest = 0;
  let mayChangeAt = 0;
  let waitTimer: ReturnType<typeof setTimeout> | undefined;

  function showLatest() {
    frameRequest = 0;
    if (!latest) return;
    const wait = mayChangeAt - performance.now();
    if (wait > 0) {
      waitTimer ??= setTimeout(() => {
        waitTimer = undefined;
        if (latest) frameRequest ||= requestAnimationFrame(showLatest);
      }, wait);
      return;
    }
    const phase = latest;
    latest = null;
    show(phase);
  }

  return (phase) => {
    const isFailure = phase.name === 'failed' || phase.name === 'broken';
    if (!isFailure) {
      latest = phase;
      frameRequest ||= requestAnimationFrame(showLatest);
      return;
    }
    cancelAnimationFrame(frameRequest);
    frameRequest = 0;
    latest = null;
    if (phase.name === 'failed') mayChangeAt = performance.now() + FAILURE_SHOWN_MS;
    show(phase);
  };
}
