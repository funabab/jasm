export const startLetterWorker = (): Worker =>
  new Worker(new URL('../workers/letter-worker.ts', import.meta.url), { type: 'module' });
