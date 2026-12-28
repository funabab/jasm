import { startBeside } from './files-folder.ts';

export const startSnapshotWorker = (): Worker =>
  startBeside(
    'snapshot-worker.js',
    import.meta.url,
    () => new Worker(new URL('./snapshot-worker.js', import.meta.url), { type: 'module' }),
  );
