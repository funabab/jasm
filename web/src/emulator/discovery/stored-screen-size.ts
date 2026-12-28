import { isString } from '../../shared/guards.ts';
import * as store from '../storage/database.ts';
import { DEFAULT_SCREEN, formatSize } from './phone-screen-sizes.ts';
import { checkScreenSize } from './screen-size-check.ts';

const runningChecks = new Map<string, Promise<string>>();

export function screenSizeFor(game: { id: string; screen?: string }, jar: ArrayBuffer, attrs: string): Promise<string> {
  if (game.screen) return Promise.resolve(game.screen);
  const key = `size/${game.id}/${jar.byteLength}`;
  let check = runningChecks.get(key);
  if (!check) {
    check = findScreenSize(key, jar, attrs).catch((e: unknown) => {
      runningChecks.delete(key);
      throw e;
    });
    runningChecks.set(key, check);
  }
  return check;
}

async function findScreenSize(key: string, jar: ArrayBuffer, attrs: string): Promise<string> {
  const stored = await store.get('kv', key, isString).catch(() => null);
  if (stored) return stored;
  const check = checkScreenSize(jar, attrs);
  const { sizes } = await check.sizes;
  const size = formatSize(sizes[0] ?? DEFAULT_SCREEN);
  check.close();
  store.put('kv', key, size).catch(() => {});
  return size;
}
