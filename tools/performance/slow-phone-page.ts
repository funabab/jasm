export interface StatsAtTime {
  fps: number;
  load: number;
  clock: number;
  at: number;
}
export interface PlayedGame {
  stats: StatsAtTime[];
  openedAfter?: number;
  shownAfter?: number;
  fault?: string;
}
declare global {
  var playedGame: PlayedGame;
}

const KEYS = ['fire', 'softl', '5', 'down'] as const;
const KEY_EVERY_MS = 1500;
const KEY_HELD_MS = 120;

function runPlayerWorkerOnThisThread(): void {
  const toWorker = new MessageChannel();
  const toPage = new MessageChannel();
  const RealWorker = window.Worker;

  class WorkerOnThisThread {
    onmessage: ((event: MessageEvent) => void) | null = null;
    readonly #loaded: Promise<unknown>;

    constructor(url: string) {
      this.#loaded = import(url);
      toPage.port1.onmessage = (event) => this.onmessage?.(event);
      toWorker.port1.onmessage = (event) => {
        window.onmessage?.(event);
      };
    }

    postMessage(message: unknown, transfer: Transferable[] = []): void {
      void this.#loaded.then(() => toWorker.port2.postMessage(message, transfer));
    }

    terminate(): void {}
  }

  Object.assign(window, {
    postMessage: (message: unknown, options: StructuredSerializeOptions) => toPage.port2.postMessage(message, options),
    Worker: function (url: string | URL, options?: WorkerOptions) {
      const isPlayer = String(url).endsWith('/player-worker.ts');
      return isPlayer ? new WorkerOnThisThread(String(url)) : new RealWorker(url, options);
    },
  });
}

runPlayerWorkerOnThisThread();
const { Player } = await import('/raw/src/emulator/player/player.ts');
const settings = new URLSearchParams(location.search);
const jar = await (await fetch(`/jar/${settings.get('jar')}`)).arrayBuffer();
const holder = document.querySelector('#holder');
if (!holder) throw new Error('the page has no #holder');

const game: PlayedGame = (window.playedGame = { stats: [] });
const began = performance.now();
const player = new Player(holder, { jar, width: 240, height: 320, silent: settings.has('silent') });
player.on('opened', () => {
  game.openedAfter = performance.now() - began;
});
player.on('detailedPicture', () => {
  game.shownAfter = performance.now() - began;
});
player.on('stats', ({ fps, load, clock }) => game.stats.push({ fps, load, clock, at: performance.now() }));
player.on('state', ({ fault }) => {
  if (fault) game.fault = fault;
});

let pressed = 0;
setInterval(() => {
  const key = KEYS[pressed++ % KEYS.length] ?? 'fire';
  player.press(key, 'measurement', true);
  setTimeout(() => player.press(key, 'measurement', false), KEY_HELD_MS);
}, KEY_EVERY_MS);
