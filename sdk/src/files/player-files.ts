import { inFolder, startWorkerFrom } from './files-folder.ts';

export const coreUrl = (): string => inFolder('jasm.wasm', () => new URL('./files/jasm.wasm', import.meta.url).href);
export const workletUrl = (): string =>
  inFolder('audio-worklet.js', () => new URL('./files/audio-worklet.js', import.meta.url).href);
export const startPlayerWorker = (): Worker =>
  startWorkerFrom(
    'player-worker.js',
    import.meta.url,
    () => new Worker(new URL('./files/player-worker.js', import.meta.url), { type: 'module' }),
  );
