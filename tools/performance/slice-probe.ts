export interface SliceTimes {
  span: number;
  wakes: number;
  idleWakes: number;
  busyMs: number;
  longest: number;
  p95: number;
}
declare global {
  var sliceProbe: { reset(): void; read(): SliceTimes };
}

export function installSliceProbe(): void {
  const longestIdleMs = 0.05;
  const mostSlices = 200_000;
  let slices: number[] = [];
  let wakes = 0;
  let idleWakes = 0;
  let busyMs = 0;
  let longest = 0;
  let startedAt = performance.now();

  const count = (ms: number) => {
    wakes++;
    busyMs += ms;
    if (ms < longestIdleMs) idleWakes++;
    if (ms > longest) longest = ms;
    if (slices.length < mostSlices) slices.push(ms);
  };
  const timed =
    <A extends unknown[]>(callback: (...parameters: A) => unknown) =>
    (...parameters: A) => {
      const before = performance.now();
      try {
        callback(...parameters);
      } finally {
        count(performance.now() - before);
      }
    };
  const realRequestAnimationFrame = window.requestAnimationFrame.bind(window);
  const realSetTimeout = window.setTimeout.bind(window);
  Object.assign(window, {
    requestAnimationFrame: (callback: FrameRequestCallback) => realRequestAnimationFrame(timed(callback)),
    setTimeout: (callback: (...parameters: unknown[]) => void, ms?: number, ...parameters: unknown[]) =>
      realSetTimeout(timed(callback), ms, ...parameters),
  });

  window.sliceProbe = {
    reset() {
      slices = [];
      wakes = idleWakes = busyMs = longest = 0;
      startedAt = performance.now();
    },
    read() {
      const sorted = slices.toSorted((a, b) => a - b);
      const span = performance.now() - startedAt;
      return { span, wakes, idleWakes, busyMs, longest, p95: sorted[Math.floor(sorted.length * 0.95)] ?? 0 };
    },
  };
}
