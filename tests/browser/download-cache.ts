import { chromium } from 'playwright-core';
import { Args } from '../../tools/lib/args.ts';
import type * as DownloadCache from '../../web/src/emulator/games/download-cache.ts';
import type { CatalogSource, Game } from '../../web/src/emulator/games/game.ts';
import type * as Database from '../../web/src/emulator/storage/database.ts';
import { Checklist } from '../lib/checklist.ts';
import { eventually } from '../lib/eventually.ts';

const USAGE = `usage: node tests/browser/download-cache.ts [SITE]
Checks web/src/emulator/games/download-cache.ts in Chrome: that no game is downloaded twice, that the limit holds, and
which game goes first. The Internet Archive is played here, nothing is fetched from it.
SITE is http://localhost:8123 if not said: node tools/website/serve.ts 8123`;

declare global {
  var cache: typeof DownloadCache;
  var database: typeof Database;
  var gameOfSize: (file: string) => Game;
  var isStored: (file: string) => Promise<boolean>;
  var pretendLastUse: (file: string, daysAgo: number) => Promise<void>;
}

const PATIENCE_MS = 15_000;
const ANSWER_DELAY_MS = 150;
const KB = 1024;
const FILLER = 7;

const [site = 'http://localhost:8123'] = new Args(USAGE).expectRest(0, 1);
const checklist = new Checklist();
const { check } = checklist;
const chrome = await chromium.launch({ channel: 'chrome', headless: true });
const context = await chrome.newContext();
const page = await context.newPage();
const inPage = <T>(action: () => T | Promise<T>): Promise<T> => page.evaluate(action);
const eventuallyInPage = (condition: () => Promise<boolean>) => eventually(() => page.evaluate(condition), PATIENCE_MS);

let downloads = 0;
await context.route('https://archive.org/**', async (route) => {
  downloads++;
  const file = decodeURIComponent(route.request().url().split('/').pop() ?? '');
  const kilobytes = Number(/(\d+)k/.exec(file)?.[1] ?? 1);
  const body = Buffer.alloc(kilobytes * KB, FILLER);
  if (file.startsWith('broken')) body.write('other');
  await new Promise((resolve) => setTimeout(resolve, ANSWER_DELAY_MS));
  await route.fulfill({ status: 200, body, headers: { 'access-control-allow-origin': '*' } });
});

async function downloadsDuring(action: () => Promise<unknown>): Promise<number> {
  const before = downloads;
  await action();
  return downloads - before;
}

await page.goto(`${site}/raw/`);
await page.evaluate(
  async ({ KB, FILLER }) => {
    globalThis.cache = await import('/raw/src/emulator/games/download-cache.ts');
    globalThis.database = await import('/raw/src/emulator/storage/database.ts');
    const { fingerprint } = await import('/raw/src/emulator/games/sources.ts');
    const source: CatalogSource = { id: 'ia', kind: 'catalog', base: 'https://archive.org/download/x/', name: 'x' };
    const fingerprints = new Map<number, string>();
    for (const kilobytes of [1, 10, 100, 20480])
      fingerprints.set(kilobytes, await fingerprint(new Uint8Array(kilobytes * KB).fill(FILLER).buffer));
    globalThis.gameOfSize = (file) => {
      const kilobytes = Number(/(\d+)k/.exec(file)?.[1] ?? 1);
      return { id: `ia/${file}`, file, title: file, source, size: kilobytes * KB, sum: fingerprints.get(kilobytes) };
    };
    globalThis.isStored = async (file) => (await database.getUnchecked('jars', `ia/${file}`)) !== undefined;
    globalThis.pretendLastUse = async (file, daysAgo) => {
      const key = `jar/ia/${file}`;
      const entry = await database.getUnchecked('games', key);
      await database.put('games', key, {
        ...(typeof entry === 'object' && entry),
        used: Date.now() - daysAgo * 24 * 60 * 60 * 1000,
      });
    };
  },
  { KB, FILLER },
);

async function checkDownloads(): Promise<void> {
  const threeAtOnce = () =>
    inPage(() =>
      Promise.all([
        cache.fetchGame(gameOfSize('a-10k.jar')),
        cache.fetchGame(gameOfSize('a-10k.jar')),
        cache.fetchGame(gameOfSize('a-10k.jar'), { played: true }),
      ]),
    );
  check('three who want a game share one download', (await downloadsDuring(threeAtOnce)) === 1);
  await eventuallyInPage(() => isStored('a-10k.jar'));
  const again = () => inPage(async () => (await cache.fetchGame(gameOfSize('a-10k.jar'))).byteLength);
  check('the second time it is here', (await downloadsDuring(again)) === 0);

  const refusals: string[] = [];
  const fetchBroken = async () => {
    refusals.push(await inPage(() => cache.fetchGame(gameOfSize('broken.jar')).then(() => 'accepted', String)));
  };
  check(
    'a file that is not the one on the list is refused, not kept, and asked for again',
    (await downloadsDuring(fetchBroken)) === 1 &&
      !(await inPage(() => isStored('broken.jar'))) &&
      (await downloadsDuring(fetchBroken)) === 1 &&
      refusals.every((refusal) => refusal.includes('not the file')),
  );

  let firstByte: number | undefined;
  const fetchDamagedCopy = async () => {
    firstByte = await inPage(async () => {
      await database.put('jars', 'ia/a-10k.jar', new ArrayBuffer(10240));
      return new Uint8Array(await cache.fetchGame(gameOfSize('a-10k.jar')))[0];
    });
  };
  check(
    'a kept copy that was changed is not played but fetched again',
    (await downloadsDuring(fetchDamagedCopy)) === 1 && firstByte === FILLER,
  );
}

async function checkLimit(): Promise<void> {
  await inPage(async () => {
    await cache.setCacheLimit(50);
    await database.put('jars', 'mine/own.jar', new ArrayBuffer(60 << 20));
    await database.put('saves', 'ia/old-20480k.jar', new Uint8Array(9));
    await cache.fetchGame(gameOfSize('old-20480k.jar'));
    await cache.fetchGame(gameOfSize('played-20480k.jar'), { played: true });
  });
  await eventuallyInPage(async () => {
    const entries = new Map(await cache.jarCache.list());
    return !!entries.get('ia/old-20480k.jar')?.used && !!entries.get('ia/played-20480k.jar')?.played;
  });
  await inPage(async () => {
    await pretendLastUse('old-20480k.jar', 2);
    await pretendLastUse('played-20480k.jar', 9);
    await pretendLastUse('a-10k.jar', 40);
    await cache.fetchGame(gameOfSize('new-20480k.jar'));
  });
  check(
    'past the limit the one that was not used for the longest time goes',
    await eventuallyInPage(async () => !(await isStored('old-20480k.jar'))),
  );
  check(
    'its save stays',
    await inPage(async () => {
      const save = await database.getUnchecked('saves', 'ia/old-20480k.jar');
      return save instanceof Uint8Array && save.length === 9;
    }),
  );
  check(
    'one that was played nine days ago outlasts one that was looked at two days ago',
    await inPage(() => isStored('played-20480k.jar')),
  );
  check('the new one is there', await inPage(() => isStored('new-20480k.jar')));
  check(
    'files the visitor added are left alone and not counted',
    await inPage(async () => {
      const own = await database.getUnchecked('jars', 'mine/own.jar');
      const { bytes } = await cache.cacheUsage();
      return own instanceof ArrayBuffer && own.byteLength === 60 << 20 && bytes <= 50 << 20 && bytes >= 40 << 20;
    }),
  );
}

async function checkOldAndTightStorage(): Promise<void> {
  check(
    'games that were kept before there was a limit are counted, and the forgotten go first',
    await inPage(async () => {
      await database.put('jars', 'ia/before.jar', new ArrayBuffer(15 << 20));
      await database.put('games', 'seen/ia/liked.jar', { last: Date.now() });
      await database.put('jars', 'ia/liked.jar', new ArrayBuffer(5 << 20));
      await cache.jarCache.sweep();
      return !(await isStored('before.jar')) && (await isStored('liked.jar'));
    }),
  );
  await inPage(async () => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (key !== 'ia/tight-100k.jar') return put.call(this, value, key);
      IDBObjectStore.prototype.put = put;
      throw new DOMException('', 'QuotaExceededError');
    };
    await cache.fetchGame(gameOfSize('tight-100k.jar'));
  });
  check(
    'a full disk makes room and keeps the new game',
    await eventuallyInPage(
      async () => (await isStored('tight-100k.jar')) && (await cache.cacheUsage()).bytes <= 26 << 20,
    ),
  );
  check(
    'pictures have a limit of their own',
    await inPage(async () => {
      for (let i = 0; i < 12; i++) await cache.previewCache.write(`ia/p${i}`, new Blob([new Uint8Array(4 << 20)]));
      await database.put('games', 'pic/ia/p5', { size: 4 << 20, used: 1 });
      await cache.previewCache.sweep();
      const kept = await cache.previewCache.list();
      return kept.length === 9 && !kept.some(([id]) => id === 'ia/p5');
    }),
  );
  check(
    "removing them all leaves the visitor's own files and saves",
    await inPage(async () => {
      await cache.clearDownloads();
      return (
        (await cache.cacheUsage()).games === 0 &&
        (await database.keys('jars')).join() === 'mine/own.jar' &&
        (await database.keys('saves')).length === 1
      );
    }),
  );
}

await checkDownloads();
await checkLimit();
await checkOldAndTightStorage();
await chrome.close();
checklist.printSummary();
process.exit(checklist.hasFailures ? 1 : 0);
