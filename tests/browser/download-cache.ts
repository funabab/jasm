// Checks web/src/emulator/games/download-cache.ts in Chrome: that no game is downloaded twice, that the limit holds, and what
// goes first. The Internet Archive is played by this script, so nothing is fetched from it.
// usage: node tools/website/serve.ts 8123 &   node tests/browser/download-cache.ts [http://localhost:8123]
// Needs playwright-core (npm install in the folder of the repository) and Chrome.
import { chromium } from 'playwright-core';
import type * as Keep from '../../web/src/emulator/games/download-cache.ts';
import type * as Store from '../../web/src/emulator/storage/database.ts';
import type { CatalogSource, Game } from '../../web/src/emulator/games/game.ts';

declare global {
  var keep: typeof Keep;
  var store: typeof Store;
  /** A game of the Internet Archive's, as this script plays it: `a-10k.jar` has 10 KB. */
  var game: (file: string) => Game;
  /** Whether its file is kept. */
  var has: (file: string) => Promise<boolean>;
  /** Makes it one that was used so many days ago. */
  var age: (file: string, days: number) => Promise<void>;
}
const site = process.argv[2] ?? 'http://localhost:8123';
const b = await chromium.launch({ channel: 'chrome', headless: true });
const c = await b.newContext();
const p = await c.newPage();
let asked: string[] = [];
let bad = 0;
let good = 0;
const ok = (what: string, v: boolean) => {
  v ? good++ : bad++;
  console.log(v ? 'ok  ' : 'FAIL', what);
};
await c.route('https://archive.org/**', async (r) => {
  const name = decodeURIComponent(r.request().url().split('/').pop() ?? '');
  asked.push(name);
  await new Promise((f) => setTimeout(f, 150));
  const size = +(/(\d+)k/.exec(name)?.[1] ?? 1) * 1024;
  const body = Buffer.alloc(size, 7);
  if (name.startsWith('broken')) body.write('other');
  await r.fulfill({ status: 200, body, headers: { 'access-control-allow-origin': '*' } });
});
await p.goto(site + '/raw/');
const run = <T>(f: () => T | Promise<T>): Promise<T> => p.evaluate(f);
const names = () => {
  const a = asked;
  asked = [];
  return a;
};
await run(async () => {
  window.keep = await import('/raw/src/emulator/games/download-cache.ts');
  window.store = await import('/raw/src/emulator/storage/database.ts');
  const source: CatalogSource = { id: 'ia', kind: 'catalog', base: 'https://archive.org/download/x/', name: 'x' };
  const { fingerprint: sumOf } = await import('/raw/src/emulator/games/sources.ts');
  const sums: Record<number, string> = {};
  for (const k of [1, 10, 100, 20480]) sums[k] = await sumOf(new Uint8Array(k * 1024).fill(7).buffer);
  window.game = (file) => {
    const k = +(/(\d+)k/.exec(file)?.[1] ?? 1);
    return { id: 'ia/' + file, file, title: file, source, size: k * 1024, sum: sums[k] };
  };
  window.has = async (file) => (await store.getUnchecked('jars', 'ia/' + file)) !== undefined;
  window.age = async (file, days) => {
    const k = 'jar/ia/' + file;
    const was = await store.getUnchecked('games', k);
    await store.put('games', k, { ...(typeof was === 'object' && was), used: Date.now() - days * 864e5 });
  };
});

await run(() =>
  Promise.all([
    keep.fetchGame(game('a-10k.jar')),
    keep.fetchGame(game('a-10k.jar')),
    keep.fetchGame(game('a-10k.jar'), { played: true }),
  ]),
);
ok('three who want a game share one download', names().length === 1);
ok(
  'the second time it is here',
  (await run(async () => (await keep.fetchGame(game('a-10k.jar'))).byteLength === 10240)) && names().length === 0,
);
ok(
  'what is not the file on the list is refused and not kept',
  await run(async () => {
    const e = await keep.fetchGame(game('broken.jar')).catch((x: unknown) => String(x));
    return typeof e === 'string' && /not the file/.test(e) && !(await has('broken.jar'));
  }),
);
ok(
  'and asked for again',
  (await run(() => keep.fetchGame(game('broken.jar')).catch(() => 1))) === 1 && names().length === 2,
);
ok(
  'a kept copy that was changed is not played but fetched again',
  (await run(async () => {
    await store.put('jars', 'ia/a-10k.jar', new ArrayBuffer(10240));
    return new Uint8Array(await keep.fetchGame(game('a-10k.jar')))[0] === 7;
  })) && names().length === 1,
);

// Three games of 20 MB each in 50 MB.
await run(() => keep.setCacheLimit(50));
await run(async () => {
  await store.put('jars', 'mine/own.jar', new ArrayBuffer(60 << 20)); // the visitor's own, larger than the limit
  await store.put('saves', 'ia/old-20480k.jar', new Uint8Array(9));
  await keep.fetchGame(game('old-20480k.jar'));
  await keep.fetchGame(game('played-20480k.jar'), { played: true });
});
await p.waitForTimeout(400);
await run(async () => {
  await age('old-20480k.jar', 2);
  await age('played-20480k.jar', 9);
  await age('a-10k.jar', 40);
});
await run(() => keep.fetchGame(game('new-20480k.jar')));
await p.waitForTimeout(2600);
ok('past the limit the one unused the longest goes', !(await run(() => has('old-20480k.jar'))));
ok(
  'its save stays',
  await run(async () => {
    const v = await store.getUnchecked('saves', 'ia/old-20480k.jar');
    return v instanceof Uint8Array && v.length === 9;
  }),
);
ok('one played nine days ago outlasts one looked at two days ago', await run(() => has('played-20480k.jar')));
ok('the new one is there', await run(() => has('new-20480k.jar')));
ok(
  'files the visitor added are left alone',
  await run(async () => {
    const v = await store.getUnchecked('jars', 'mine/own.jar');
    return v instanceof ArrayBuffer && v.byteLength === 60 << 20;
  }),
);
ok(
  'the count leaves them out',
  await run(async () => {
    const h = await keep.cacheUsage();
    return h.bytes <= 50 << 20 && h.bytes >= 40 << 20;
  }),
);

// Games kept by the site before there was a limit have no note of their own.
await run(async () => {
  await store.put('jars', 'ia/before.jar', new ArrayBuffer(15 << 20));
  await store.put('games', 'seen/ia/liked.jar', { last: Date.now() });
  await store.put('jars', 'ia/liked.jar', new ArrayBuffer(5 << 20));
  await keep.jarCache.sweep();
});
ok(
  'games from before the limit are counted, and the forgotten go first',
  await run(async () => !(await has('before.jar')) && (await has('liked.jar'))),
);
ok(
  'a full disk makes room and keeps the new game',
  await run(async () => {
    const was = IDBObjectStore.prototype.put;
    let failed = false;
    IDBObjectStore.prototype.put = function (v, k) {
      if (k === 'ia/tight-100k.jar' && !failed) {
        failed = true;
        throw new DOMException('', 'QuotaExceededError');
      }
      return was.call(this, v, k);
    };
    await keep.fetchGame(game('tight-100k.jar'));
    await new Promise((f) => setTimeout(f, 800));
    IDBObjectStore.prototype.put = was;
    return failed && (await has('tight-100k.jar')) && (await keep.cacheUsage()).bytes <= 26 << 20;
  }),
);
ok(
  'pictures have a limit of their own',
  await run(async () => {
    for (let i = 0; i < 12; i++) await keep.previewCache.write('ia/p' + i, new Blob([new Uint8Array(4 << 20)]));
    await store.put('games', 'pic/ia/p5', { size: 4 << 20, used: 1 });
    await keep.previewCache.sweep();
    const l = await keep.previewCache.list();
    return l.length === 9 && !l.some(([id]) => id === 'ia/p5');
  }),
);
await run(() => keep.clearDownloads());
ok(
  'removing them all leaves the visitor’s own files and saves',
  await run(
    async () =>
      (await keep.cacheUsage()).games === 0 &&
      (await store.keys('jars')).join() === 'mine/own.jar' &&
      (await store.keys('saves')).length === 1,
  ),
);
await b.close();
console.log(`${good} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
