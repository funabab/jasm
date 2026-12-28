export const coreUrl = (): string => new URL('../../../bin/jasm.wasm', import.meta.url).href;
export const workletUrl = (): string => new URL('../audio/audio-worklet.js', import.meta.url).href;
export const startPlayerWorker = (): Worker =>
  new Worker(new URL('../workers/player-worker.ts', import.meta.url), { type: 'module' });
