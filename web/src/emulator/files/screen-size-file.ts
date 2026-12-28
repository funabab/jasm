export const startScreenSizeWorker = (): Worker =>
  new Worker(new URL('../workers/screen-size-worker.ts', import.meta.url), { type: 'module' });
