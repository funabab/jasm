import type { BrowserContext } from 'playwright-core';
import type { Message, WorkerMessages } from '../../web/src/emulator/messages.ts';

export interface WatchedWorker {
  worker: Worker;
  startsFrom?: 'its beginning' | 'a recorded opening' | 'where it was left';
  jarBytes: number;
  openedAt: number;
  hasEnded: boolean;
  keys: string[];
  touches: [what: number, x: number, y: number][];
}

declare global {
  var gameWorkers: WatchedWorker[];
}

export const watchGameWorkers = (context: BrowserContext): Promise<unknown> =>
  context.addInitScript(() => {
    globalThis.gameWorkers = [];
    const RealWorker = Worker;
    globalThis.Worker = class extends RealWorker {
      readonly watched?: WatchedWorker;
      constructor(...args: ConstructorParameters<typeof Worker>) {
        super(...args);
        if (!/\/player-worker/.test(String(args[0]))) return;
        const watched: WatchedWorker = {
          worker: this,
          jarBytes: 0,
          openedAt: 0,
          hasEnded: false,
          keys: [],
          touches: [],
        };
        this.watched = watched;
        gameWorkers.push(watched);
        this.addEventListener('message', ({ data }: MessageEvent<{ type?: string }>) => {
          if (data.type === 'opened') watched.openedAt = performance.now();
        });
      }
      override postMessage(message: Message<WorkerMessages>, options?: Transferable[] | StructuredSerializeOptions) {
        const { watched } = this;
        if (watched && message.type === 'open') {
          watched.jarBytes = message.jar.byteLength;
          if (message.opening) watched.startsFrom = 'a recorded opening';
          else watched.startsFrom = message.moment ? 'where it was left' : 'its beginning';
        }
        if (message.type === 'key') watched?.keys.push((message.down ? '' : '-') + message.code);
        if (message.type === 'pointer')
          watched?.touches.push([message.what, Math.round(message.x), Math.round(message.y)]);
        if (Array.isArray(options)) super.postMessage(message, options);
        else super.postMessage(message, options);
      }
      override terminate() {
        if (this.watched) this.watched.hasEnded = true;
        super.terminate();
      }
    };
  });
