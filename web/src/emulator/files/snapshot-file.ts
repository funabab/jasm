export const startSnapshotWorker = (): Worker =>
  new Worker(new URL('../workers/snapshot-worker.ts', import.meta.url), { type: 'module' });
