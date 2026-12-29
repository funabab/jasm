import { isNumber } from './guards.ts';
import { fetchSiteFile } from './site-files.ts';
import { readItem, sessionStore, writeItem } from '../emulator/storage/web-storage.ts';

const PAUSES_MS = [500, 2000, 5000];
const LAST_RELOAD_KEY = 'jasm.renewed';
const SHORTEST_TIME_BETWEEN_RELOADS_MS = 60_000;

const isPlayingGame = () => !!document.querySelector('.zen');

export async function loadPatiently<T>(load: () => Promise<T>): Promise<T> {
  for (const pause of PAUSES_MS) {
    try {
      return await load();
    } catch {
      await new Promise((resolve) => setTimeout(resolve, pause));
    }
  }
  return load();
}

export async function reloadIfOutdated(): Promise<void> {
  const ownScript = document.querySelector('script[type="module"][src]')?.getAttribute('src');
  const lastReload = readItem(sessionStore, LAST_RELOAD_KEY, isNumber) ?? 0;
  if (!ownScript || Date.now() - lastReload < SHORTEST_TIME_BETWEEN_RELOADS_MS) return;
  const newestPage = await fetchSiteFile(location.pathname).then(
    (response) => response.text(),
    () => null,
  );
  if (newestPage === null || newestPage.includes(ownScript) || isPlayingGame()) return;
  if (writeItem(sessionStore, LAST_RELOAD_KEY, Date.now())) location.reload();
}
