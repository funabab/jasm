// Checks web/js/keep.js in Chrome: that no game is downloaded twice, that the limit holds, and what
// goes first. The Internet Archive is played by this script, so nothing is fetched from it.
// usage: node tools/serve.mjs 8123 &   node tools/keep.mjs [http://localhost:8123]
// Needs playwright-core (npm i --prefix tools/rivals playwright-core) and Chrome.
import { chromium } from './rivals/node_modules/playwright-core/index.mjs';
const site = process.argv[2] ?? 'http://localhost:8123';
const b = await chromium.launch({ channel: 'chrome', headless: true }), c = await b.newContext(), p = await c.newPage();
let asked = [], bad = 0, good = 0;
const ok = (what, v) => { v ? good++ : bad++; console.log(v ? 'ok  ' : 'FAIL', what); };
await c.route('https://archive.org/**', async (r) => {
  const name = decodeURIComponent(r.request().url().split('/').pop()); asked.push(name);
  await new Promise((f) => setTimeout(f, 150));
  const size = +/(\d+)k/.exec(name)?.[1] * 1024 || 1024, body = Buffer.alloc(size, 7);
  if (!name.startsWith('broken')) body.write('PK');
  await r.fulfill({ status: 200, body, headers: { 'access-control-allow-origin': '*' } });
});
await p.goto(site + '/404', { waitUntil: 'commit' }); await p.setContent('<p>keep');
const run = (f, a) => p.evaluate(f, a), names = () => { const a = asked; asked = []; return a; };
await run(async (s) => {
  window.keep = await import(s + '/js/keep.js'); window.store = await import(s + '/js/store.js');
  const source = { id: 'ia', kind: 'archive', item: 'x', name: 'x' };
  window.game = (file) => ({ id: 'ia/' + file, file, title: file, source });
  window.has = async (file) => (await store.get('jars', 'ia/' + file)) !== undefined;
  window.age = async (file, days) => { const k = 'jar/ia/' + file; await store.put('games', k, { ...await store.get('games', k), used: Date.now() - days * 864e5 }); };
}, site);

await run(() => Promise.all([keep.fetched(game('a-10k.jar')), keep.fetched(game('a-10k.jar')), keep.fetched(game('a-10k.jar'), { played: true })]));
ok('three who want a game share one download', names().length === 1);
ok('the second time it is here', await run(async () => (await keep.fetched(game('a-10k.jar'))).byteLength === 10240) && names().length === 0);
ok('what is no JAR is refused and not kept', await run(async () => { const e = await keep.fetched(game('broken.jar')).catch((x) => x.message); return /not a JAR/.test(e) && !await has('broken.jar'); }));
ok('and asked for again', await run(() => keep.fetched(game('broken.jar')).catch(() => 1)) === 1 && names().length === 2);

// Three games of 20 MB each in 50 MB.
await run(() => keep.setLimit(50));
await run(async () => {
  await store.put('jars', 'mine/own.jar', new ArrayBuffer(60 << 20)); // the visitor's own, larger than the limit
  await store.put('saves', 'ia/old-20480k.jar', new Uint8Array(9));
  await store.put('jars', 'ia/old-20480k.jar.jad', new Uint8Array(9));
  await keep.fetched(game('old-20480k.jar')); await keep.fetched(game('played-20480k.jar'), { played: true });
});
await p.waitForTimeout(400);
await run(async () => { await age('old-20480k.jar', 2); await age('played-20480k.jar', 9); await age('a-10k.jar', 40); });
await run(() => keep.fetched(game('new-20480k.jar'))); await p.waitForTimeout(2600);
ok('past the limit the one unused the longest goes', !await run(() => has('old-20480k.jar')));
ok('its .jad goes with it', await run(async () => await store.get('jars', 'ia/old-20480k.jar.jad') === undefined));
ok('its save stays', await run(async () => (await store.get('saves', 'ia/old-20480k.jar'))?.length === 9));
ok('one played nine days ago outlasts one looked at two days ago', await run(() => has('played-20480k.jar')));
ok('the new one is there', await run(() => has('new-20480k.jar')));
ok('files the visitor added are left alone', await run(async () => (await store.get('jars', 'mine/own.jar'))?.byteLength === 60 << 20));
ok('the count leaves them out', await run(async () => { const h = await keep.held(); return h.bytes <= 50 << 20 && h.bytes >= 40 << 20; }));

// Games kept by the site before there was a limit have no note of their own.
await run(async () => { await store.put('jars', 'ia/before.jar', new ArrayBuffer(15 << 20)); await store.put('games', 'seen/ia/liked.jar', { last: Date.now() }); await store.put('jars', 'ia/liked.jar', new ArrayBuffer(5 << 20)); await keep.jars.sweep(); });
ok('games from before the limit are counted, and the forgotten go first', await run(async () => !await has('before.jar') && await has('liked.jar')));
ok('a full disk makes room and keeps the new game', await run(async () => {
  const was = IDBObjectStore.prototype.put; let failed = false;
  IDBObjectStore.prototype.put = function (v, k) { if (k === 'ia/tight-100k.jar' && !failed) { failed = true; throw new DOMException('', 'QuotaExceededError'); } return was.call(this, v, k); };
  await keep.fetched(game('tight-100k.jar')); await new Promise((f) => setTimeout(f, 800));
  IDBObjectStore.prototype.put = was;
  return failed && await has('tight-100k.jar') && (await keep.held()).bytes <= 26 << 20;
}));
ok('pictures have a limit of their own', await run(async () => {
  for (let i = 0; i < 12; i++) await keep.pictures.write('ia/p' + i, new Blob([new Uint8Array(4 << 20)]));
  await store.put('games', 'pic/ia/p5', { size: 4 << 20, used: 1 }); await keep.pictures.sweep();
  const l = await keep.pictures.list(); return l.length === 9 && !l.some(([id]) => id === 'ia/p5');
}));
await run(() => keep.clear());
ok('removing them all leaves the visitor’s own files and saves', await run(async () => (await keep.held()).games === 0 && (await store.keys('jars')).join() === 'mine/own.jar' && (await store.keys('saves')).length === 1));
await b.close();
console.log(`${good} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
