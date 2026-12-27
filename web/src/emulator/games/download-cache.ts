import { errorName } from '../../shared/errors.ts';
import { isArrayBuffer, isNumber } from '../../shared/guards.ts';
import * as store from '../storage/database.ts';
import { ADDED_JAR_PREFIX } from './added-files.ts';
import { toStoredGame } from './game.ts';
import type { Game, StoredGame } from './game.ts';
import { EMERGENCY_FILL, LimitedCache } from './limited-cache.ts';
import * as sources from './sources.ts';

const MEGABYTE = 1048576;
export const CACHE_LIMITS_MB = [50, 150, 500];
const DEFAULT_CACHE_LIMIT_MB = 150;
const MAX_SHARE_OF_QUOTA = 1 / 4;
const CACHE_LIMIT_KEY = 'keep';
const MAX_PARALLEL_DOWNLOADS = 5;

export async function cacheLimitMb(): Promise<number> {
  const chosen = await store.get('kv', CACHE_LIMIT_KEY, isNumber);
  return chosen && chosen > 0 ? chosen : DEFAULT_CACHE_LIMIT_MB;
}

async function jarLimitBytes(): Promise<number> {
  const [limitMb, estimate] = await Promise.all([
    cacheLimitMb().catch(() => DEFAULT_CACHE_LIMIT_MB),
    navigator.storage?.estimate?.().catch(() => null),
  ]);
  return Math.min(limitMb * MEGABYTE, estimate?.quota ? estimate.quota * MAX_SHARE_OF_QUOTA : Infinity);
}

export const jarCache = new LimitedCache({
  table: 'jars',
  valuePrefix: '',
  entryPrefix: 'jar/',
  limitBytes: jarLimitBytes,
  touchIntervalMs: 6e4,
  isForeignKey: (key) => key.startsWith(ADDED_JAR_PREFIX) || key.endsWith('.jad'),
});
export const previewCache = new LimitedCache({
  table: 'games',
  valuePrefix: 'find/',
  entryPrefix: 'pic/',
  limitBytes: async () => 40 * MEGABYTE,
  touchIntervalMs: 864e5,
});

export async function setCacheLimit(limitMb: number): Promise<void> {
  await store.put('kv', CACHE_LIMIT_KEY, limitMb);
  await jarCache.sweep();
}

export async function cacheUsage(): Promise<{ games: number; bytes: number }> {
  const entries = await jarCache.list();
  return { games: entries.length, bytes: entries.reduce((sum, [, entry]) => sum + entry.size, 0) };
}

export async function clearDownloads(): Promise<void> {
  for (const [id] of await jarCache.list()) await jarCache.drop(id);
}

export async function putUserData(table: store.Table, key: string, value: unknown): Promise<void> {
  try {
    await store.put(table, key, value);
  } catch (e) {
    if (errorName(e) !== 'QuotaExceededError') throw e;
    await jarCache.sweep(EMERGENCY_FILL);
    await store.put(table, key, value);
  }
}

interface Download {
  progressListeners: Set<(part: number) => void>;
  start: () => void;
  jar: Promise<ArrayBuffer>;
}

const unfinishedDownloads = new Map<string, Download>();
const waitingDownloads: Download[] = [];
let runningDownloads = 0;

export async function fetchGame(
  game: Game,
  { played = false, onProgress }: { played?: boolean; onProgress?: (part: number) => void } = {},
): Promise<ArrayBuffer> {
  if (sources.isOwnFile(game)) return sources.openGame(game);
  const record: StoredGame = { ...toStoredGame(game), ...(game.whole && { whole: game.whole }) };
  const cached = await jarCache.read(game.id, isArrayBuffer, played, record);
  if (cached && (await sources.isGenuine(game, cached))) return cached;
  const download = unfinishedDownloads.get(game.id) ?? queueDownload(game, record);
  if (played && waitingDownloads.includes(download)) startDownload(download);
  if (onProgress) download.progressListeners.add(onProgress);
  const jar = await download.jar;
  if (played) jarCache.touch(game.id, jar.byteLength, true).catch(() => {});
  return jar;
}

function queueDownload(game: Game, record: StoredGame): Download {
  const progressListeners: Download['progressListeners'] = new Set();
  let start = () => {};
  const started = new Promise<void>((resolve) => {
    start = resolve;
  });
  const download = async () => {
    await started;
    try {
      const jar = await sources.openGame(game, (part) => {
        for (const listener of progressListeners) listener(part);
      });
      jarCache.write(game.id, jar, false, record).catch(() => {});
      return jar;
    } finally {
      unfinishedDownloads.delete(game.id);
      runningDownloads--;
      startNextDownload();
    }
  };
  const queued = { progressListeners, start, jar: download() };
  unfinishedDownloads.set(game.id, queued);
  waitingDownloads.push(queued);
  startNextDownload();
  return queued;
}

function startNextDownload(): void {
  const latest = waitingDownloads.at(-1);
  if (latest && runningDownloads < MAX_PARALLEL_DOWNLOADS) startDownload(latest);
}

function startDownload(download: Download): void {
  const i = waitingDownloads.indexOf(download);
  if (i >= 0) waitingDownloads.splice(i, 1);
  runningDownloads++;
  download.start();
}
