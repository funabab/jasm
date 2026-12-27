import { errorName } from '../../shared/errors.ts';
import { isArrayBuffer, isBlob, isBoolean, isNumber, isRecord, recordOf } from '../../shared/guards.ts';
import type { Guard } from '../../shared/guards.ts';
import * as store from '../storage/database.ts';
import { isPlayedGame, isStoredGame } from './game.ts';
import type { StoredGame } from './game.ts';

export interface CacheEntry {
  size: number;
  used: number;
  played?: boolean;
  of?: StoredGame;
}

interface CacheOptions {
  table: 'jars' | 'games';
  valuePrefix: string;
  entryPrefix: string;
  limitBytes: () => Promise<number>;
  touchIntervalMs: number;
  isForeignKey?: (key: string) => boolean;
}

const PLAYED_BONUS_MS = 30 * 864e5;
const SWEEP_DELAY_MS = 1500;
const FILL_AFTER_SWEEP = 0.9;
export const EMERGENCY_FILL = 0.5;

const isCacheEntry = recordOf<CacheEntry>({ size: isNumber, used: isNumber }, { played: isBoolean, of: isStoredGame });

function byteSize(value: unknown): number {
  if (isArrayBuffer(value)) return value.byteLength;
  const blob = isRecord(value) && isBlob(value.png) ? value.png : value;
  return isBlob(blob) ? blob.size : 0;
}

const evictionTime = (entry: CacheEntry) => entry.used + (entry.played ? PLAYED_BONUS_MS : 0);

export class LimitedCache {
  private readonly options: CacheOptions;
  private sweepTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(options: CacheOptions) {
    this.options = options;
  }

  async read<T>(id: string, isExpected: Guard<T>, played = false, game?: StoredGame): Promise<T | undefined> {
    const { table, valuePrefix } = this.options;
    const value = await store.get(table, valuePrefix + id, isExpected).catch(() => undefined);
    if (value !== undefined) this.touch(id, byteSize(value), played, game).catch(() => {});
    return value;
  }

  touch(id: string, size: number, played: boolean, game?: StoredGame): Promise<void> {
    const now = Date.now();
    return store.update('games', this.options.entryPrefix + id, (stored): CacheEntry | undefined => {
      const previous = isCacheEntry(stored) ? stored : undefined;
      const isRecent = previous && now - previous.used < this.options.touchIntervalMs;
      const addsGame = !!game && !previous?.of;
      if (isRecent && !played && !addsGame) return undefined;
      const knownGame = game ?? previous?.of;
      return {
        size,
        used: now,
        ...(knownGame && { of: knownGame }),
        ...((played || previous?.played) && { played: true }),
      };
    });
  }

  async write(id: string, value: unknown, played = false, game?: StoredGame): Promise<void> {
    const { table, valuePrefix } = this.options;
    try {
      await store.put(table, valuePrefix + id, value);
    } catch (e) {
      if (errorName(e) !== 'QuotaExceededError') throw e;
      await this.sweep(EMERGENCY_FILL);
      await store.put(table, valuePrefix + id, value);
    }
    await this.touch(id, byteSize(value), played, game);
    clearTimeout(this.sweepTimer);
    this.sweepTimer = setTimeout(() => void this.sweep().catch(() => {}), SWEEP_DELAY_MS);
  }

  async drop(id: string): Promise<void> {
    await store.remove(this.options.table, this.options.valuePrefix + id);
    await store.remove('games', this.options.entryPrefix + id);
  }

  async list(): Promise<[id: string, entry: CacheEntry][]> {
    const { table, valuePrefix, entryPrefix, isForeignKey } = this.options;
    const [keys, storedEntries] = await Promise.all([
      store.keys(table),
      store.getByPrefix('games', entryPrefix, isCacheEntry),
    ]);
    const entriesWithoutValue = new Map(storedEntries.map(([key, entry]) => [key.slice(entryPrefix.length), entry]));
    const listed: [string, CacheEntry][] = [];
    for (const key of keys) {
      if (!key.startsWith(valuePrefix) || isForeignKey?.(key)) continue;
      const id = key.slice(valuePrefix.length);
      listed.push([id, entriesWithoutValue.get(id) ?? (await this.createMissingEntry(id))]);
      entriesWithoutValue.delete(id);
    }
    for (const id of entriesWithoutValue.keys()) await store.remove('games', entryPrefix + id);
    return listed;
  }

  async sweep(emergencyFill?: number): Promise<void> {
    const entries = await this.list();
    const limit = await this.options.limitBytes();
    let total = entries.reduce((sum, [, entry]) => sum + entry.size, 0);
    let target = total > limit ? limit * FILL_AFTER_SWEEP : total;
    if (emergencyFill) target = Math.min(total, limit) * emergencyFill;
    entries.sort(([, a], [, b]) => evictionTime(a) - evictionTime(b));
    for (const [id, entry] of entries) {
      if (total <= target) break;
      await this.drop(id);
      total -= entry.size;
    }
  }

  private async createMissingEntry(id: string): Promise<CacheEntry> {
    const { table, valuePrefix, entryPrefix } = this.options;
    const playedGame = await store.get('games', 'seen/' + id, isPlayedGame);
    const entry: CacheEntry = {
      size: byteSize(await store.getUnchecked(table, valuePrefix + id)),
      used: playedGame?.last ?? 0,
      ...(playedGame && { played: true }),
    };
    await store.put('games', entryPrefix + id, entry);
    return entry;
  }
}
