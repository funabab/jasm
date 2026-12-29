import { startBeside } from './files-folder.ts';

export const startLetterWorker = (): Worker =>
  startBeside(
    'letter-worker.js',
    import.meta.url,
    () => new Worker(new URL('./letter-worker.js', import.meta.url), { type: 'module' }),
  );
