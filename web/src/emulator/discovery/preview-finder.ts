import { AppError } from '../../shared/errors.ts';
import { isBlob, isNumber, isString, oneOf, recordOf } from '../../shared/guards.ts';
import * as cache from '../games/download-cache.ts';
import { isTurn } from '../games/game.ts';
import type { Game } from '../games/game.ts';
import { readAttributes } from '../games/sources.ts';
import { loadedCore } from '../machine/machine.ts';
import { emulatorReady } from '../machine/core-file.ts';
import type { PreviewJob, PreviewMoment, PreviewResult } from '../messages.ts';
import type { Turn } from '../player/rotation.ts';
import { DEFAULT_SCREEN, parseSize } from './phone-screen-sizes.ts';
import { screenSizeFor } from './stored-screen-size.ts';

export interface PreviewNote {
  v: number;
  kind?: PreviewMoment['kind'];
  until?: number;
  keys?: string;
  rate?: number;
  png?: Blob;
  turn?: Turn;
  fault?: string;
  ms?: number;
  log?: PreviewResult['log'];
}

type PreviewGame = Pick<Game, 'id' | 'title' | 'file' | 'source' | 'still' | 'turn' | 'sum' | 'size' | 'screen'> &
  Partial<Game>;

interface PreviewSearch {
  game: PreviewGame;
  jar?: ArrayBuffer;
  aborter: AbortController;
  requesters: number;
  result: Promise<PreviewNote>;
}
interface QueuedSearch {
  search: Pick<PreviewSearch, 'game' | 'jar' | 'aborter'>;
  resolve(note: PreviewNote): void;
  reject(error: unknown): void;
}

const FINDER_VERSION = 16;
const MAX_PARALLEL_SEARCHES = 5;
const WORKER_TIMEOUT_MS = 20000;
const isFastDevice = navigator.hardwareConcurrency > 4 && !matchMedia('(pointer: coarse)').matches;
const MAX_WORKERS = isFastDevice ? 2 : 1;

const isPreviewNote = recordOf<Omit<PreviewNote, 'log'>>(
  { v: isNumber },
  {
    kind: oneOf('play', 'moving', 'still', 'title'),
    until: isNumber,
    keys: isString,
    rate: isNumber,
    png: isBlob,
    turn: isTurn,
    fault: isString,
    ms: isNumber,
  },
);

const searches = new Map<string, PreviewSearch>();
const queue: QueuedSearch[] = [];
const waitingForWorker: (() => void)[] = [];
let runningSearches = 0;
let runningWorkers = 0;

export async function storedPreview(game: { id: string; turn?: Turn }): Promise<PreviewNote | undefined> {
  const note = await cache.previewCache.read(game.id, isPreviewNote);
  const isCurrent = note?.v === FINDER_VERSION && (note.turn ?? '') === (game.turn ?? '');
  return isCurrent ? note : undefined;
}

export function findPreview(
  game: PreviewGame,
  { signal, jar }: { signal?: AbortSignal; jar?: ArrayBuffer } = {},
): Promise<PreviewNote> {
  if (signal?.aborted) return Promise.reject(signal.reason);
  const search = searches.get(game.id) ?? startSearch(game, jar);
  search.jar ??= jar;
  search.requesters++;
  if (!signal) return search.result;
  return new Promise((resolve, reject) => {
    signal.addEventListener(
      'abort',
      () => {
        reject(signal.reason);
        search.requesters--;
        if (search.requesters > 0) return;
        forgetSearch(search);
        search.aborter.abort(signal.reason);
      },
      { once: true },
    );
    search.result.then(resolve, reject);
  });
}

function startSearch(game: PreviewGame, jar?: ArrayBuffer): PreviewSearch {
  const request = { game, jar, aborter: new AbortController(), requesters: 0 };
  const search: PreviewSearch = Object.assign(request, {
    result: storedPreview(game).then((stored) => stored ?? enqueue(request)),
  });
  searches.set(game.id, search);
  search.result.catch(() => {}).finally(() => forgetSearch(search));
  return search;
}

function forgetSearch(search: PreviewSearch): void {
  if (searches.get(search.game.id) === search) searches.delete(search.game.id);
}

function enqueue(search: QueuedSearch['search']): Promise<PreviewNote> {
  const { signal } = search.aborter;
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const queued: QueuedSearch = { search, resolve, reject };
    signal.addEventListener(
      'abort',
      () => {
        const i = queue.indexOf(queued);
        if (i < 0) return;
        queue.splice(i, 1);
        reject(signal.reason);
      },
      { once: true },
    );
    queue.push(queued);
    void runLatestSearch();
  });
}

async function runLatestSearch(): Promise<void> {
  const latest = runningSearches < MAX_PARALLEL_SEARCHES && queue.pop();
  if (!latest) return;
  runningSearches++;
  try {
    latest.resolve(await runSearch(latest.search));
  } catch (e) {
    latest.reject(e);
  }
  runningSearches--;
  void runLatestSearch();
}

async function runSearch({ game, jar: givenJar, aborter }: QueuedSearch['search']): Promise<PreviewNote> {
  const [jar, attrs] = await Promise.all([givenJar ?? cache.fetchGame(game), readAttributes(game), emulatorReady()]);
  await acquireWorkerSlot();
  let result: PreviewResult;
  try {
    aborter.signal.throwIfAborted();
    const [width, height] = parseSize(await screenSizeFor(game, jar, attrs)) ?? DEFAULT_SCREEN;
    const { still, turn } = game;
    result = await runWorker({ core: loadedCore(), jar, attrs, width, height, knownMoment: still || undefined, turn });
  } finally {
    releaseWorkerSlot();
  }
  const note: PreviewNote = {
    v: FINDER_VERSION,
    ...result.moment,
    png: result.picture ?? undefined,
    turn: game.turn,
    ms: result.searchMs,
    log: result.log,
    fault: result.fault || undefined,
  };
  cache.previewCache.write(game.id, note).catch(() => {});
  return note;
}

async function acquireWorkerSlot(): Promise<void> {
  if (runningWorkers >= MAX_WORKERS) await new Promise<void>((resolve) => waitingForWorker.push(resolve));
  else runningWorkers++;
}

function releaseWorkerSlot(): void {
  const handOver = waitingForWorker.pop();
  if (handOver) handOver();
  else runningWorkers--;
}

function runWorker(job: PreviewJob): Promise<PreviewResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../workers/preview-finder-worker.ts', import.meta.url), { type: 'module' });
    const timeout = setTimeout(() => {
      stop();
      resolve({ fault: 'not-responding' });
    }, WORKER_TIMEOUT_MS);
    const stop = () => {
      clearTimeout(timeout);
      worker.terminate();
    };
    worker.onmessage = ({ data }: MessageEvent<PreviewResult>) => {
      stop();
      if (data.error) reject(new Error(data.error));
      else resolve(data);
    };
    worker.onerror = (e) => {
      stop();
      reject(new AppError('site-file-missing', e.message ?? 'preview-finder-worker.ts did not come'));
    };
    worker.postMessage(job);
  });
}
