import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { fakeWebStorage, installFakeIndexedDb } from './browser-storage.ts';
import { readItem, writeItem } from '../../web/src/emulator/storage/web-storage.ts';
import { isRecord, isStringList } from '../../web/src/shared/guards.ts';
import { must } from '../../tools/lib/args.ts';
import type { Setting, Settings } from '../../web/src/player/settings.ts';

let readDelaysMs: Record<string, number> = {};
const tables = installFakeIndexedDb((_table, key) => readDelaysMs[key] ?? 0);
const store = await import('../../web/src/emulator/storage/database.ts');
const conf = await import('../../web/src/player/settings.ts');
const { cfg, DEFAULTS } = conf;
const kv = () => must(tables.get('kv'), 'the table kv');
const storeInstead = (values: Record<string, unknown>) => {
  kv().clear();
  for (const [k, v] of Object.entries(values)) kv().set(k, v);
};
const waitForDatabase = () => store.getUnchecked('kv', 'any key');
await waitForDatabase();
beforeEach(async () => {
  readDelaysMs = {};
  storeInstead({});
  await conf.choose(null);
  await conf.start();
});

test('without anything kept, the defaults hold', () => assert.deepEqual({ ...cfg }, DEFAULTS));
test('a change is kept, for all games or for one, by what it is about', async () => {
  await conf.choose('a');
  conf.set('volume', 0.3);
  conf.set('speed', 2);
  await waitForDatabase();
  assert.deepEqual(kv().get('settings'), { volume: 0.3 });
  assert.deepEqual(kv().get('settings/a'), { speed: 2 });
  await conf.choose('b');
  assert.equal(cfg.speed, 1);
  assert.equal(cfg.volume, 0.3);
  await conf.choose('a');
  assert.equal(cfg.speed, 2);
});
test('a game can have a taste of its own, and lose it again', async () => {
  await conf.choose('a');
  conf.keepAlone(true);
  conf.set('volume', 0.1);
  conf.set('turn', 'cw');
  assert.ok(conf.differs());
  await conf.choose('b');
  assert.equal(cfg.volume, DEFAULTS.volume);
  await conf.choose('a');
  assert.equal(cfg.volume, 0.1);
  conf.keepAlone(false);
  assert.equal(cfg.volume, DEFAULTS.volume);
  assert.equal(cfg.turn, 'cw', 'what describes the game stays');
});
test('what older versions kept is understood', async () => {
  storeInstead({ settings: { look: 'detail', tick: false, keypad: true } });
  await conf.start();
  assert.deepEqual([cfg.look, cfg.tick, cfg.keypad], [DEFAULTS.look, 0, 'all']);
});
test('every choice the settings offer is taken', async () => {
  const take = <K extends Setting>(k: K, ...all: Settings[K][]) => {
    for (const v of all) {
      conf.set(k, v);
      assert.equal(cfg[k], v, k);
    }
  };
  take('fit', 'fill', 'whole', 'half');
  take('keypad', 'all', 'few', 'none');
  take('diagonals', 'arrows', 'numbers', 'off');
  take('turn', 'auto', 'none', 'cw', 'ccw');
  take('maker', 0, 1, 2, 3, 4);
  take('frameMs', 0, 16, 33, 50, 66);
  take('speed', 0.5, 1, 2, 4);
  take('tick', 0, 12, 25);
  take('volume', 0, 1);
  take('screen', 'auto', '96x65', '640x360');
});
test('a value that makes no sense counts as none', async () => {
  storeInstead({
    settings: {
      volume: 'loud',
      look: 'nothing',
      dead: null,
      keyboard: 7,
      pad: [],
      speed: -4,
      screen: 'big',
      bend: 'no',
      fit: 3,
      new: 1,
    },
    'settings/a': 'text',
    'settings/b': { volume: 9, speed: NaN },
  });
  await conf.start();
  assert.deepEqual({ ...cfg }, DEFAULTS);
  for (const g of ['a', 'b']) {
    await conf.choose(g);
    assert.equal(cfg.volume, DEFAULTS.volume);
    assert.equal(cfg.speed, 1);
  }
});
test('settings that come late do not replace those of the next game', async () => {
  storeInstead({ 'settings/a': { speed: 4 }, 'settings/b': { speed: 2 } });
  readDelaysMs = { 'settings/a': 40 };
  const a = conf.choose('a');
  const b = conf.choose('b');
  await Promise.all([a, b]);
  assert.equal(cfg.speed, 2);
  const again = conf.choose('a');
  const none = conf.choose(null);
  await Promise.all([again, none]);
  assert.equal(cfg.speed, 1);
});
test('the same game as another file begins with its taste, not with what describes the file', async () => {
  storeInstead({ 'settings/a': { alone: true, volume: 0.2, screen: '96x65' } });
  await conf.follow('a', 'b');
  assert.deepEqual(kv().get('settings/b'), { alone: true, volume: 0.2 });
  storeInstead({ 'settings/a': { alone: true, volume: 0.2 }, 'settings/b': { speed: 2 } });
  await conf.follow('a', 'b');
  assert.deepEqual(kv().get('settings/b'), { speed: 2 });
});

test('text that was kept is read only if it is what it should be', () => {
  const s = fakeWebStorage({ good: '{"a":1}', cut: '{"a":', list: '["x"]', mixed: '["x",1]', none: 'null' });
  const at = () => s;
  assert.deepEqual(readItem(at, 'good', isRecord), { a: 1 });
  for (const k of ['cut', 'list', 'none', 'missing']) assert.equal(readItem(at, k, isRecord), undefined, k);
  assert.deepEqual(readItem(at, 'list', isStringList), ['x']);
  assert.equal(readItem(at, 'mixed', isStringList), undefined);
  assert.ok(writeItem(at, 'new', [1]));
  assert.equal(s.all.get('new'), '[1]');
});
test('a browser that keeps nothing is no error', () => {
  const s = fakeWebStorage({}, true);
  assert.equal(
    readItem(() => s, 'a', isRecord),
    undefined,
  );
  assert.equal(
    writeItem(() => s, 'a', 1),
    false,
  );
  assert.equal(
    readItem(
      () => {
        throw new Error('refused');
      },
      'a',
      isRecord,
    ),
    undefined,
  );
});
