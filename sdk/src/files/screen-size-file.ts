import { startWorkerFrom } from './files-folder.ts';

export const startScreenSizeWorker = (): Worker =>
  startWorkerFrom(
    'screen-size-worker.js',
    import.meta.url,
    () => new Worker(new URL('./files/screen-size-worker.js', import.meta.url), { type: 'module' }),
  );
