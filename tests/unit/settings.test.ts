import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import { must } from '../../tools/lib/args.ts';
import type { Setting, Settings } from '../../web/src/player/settings.ts';
import { installFakeIndexedDb } from './browser-storage.ts';

let readDelaysMs: Record<string, number> = {};
const tables = installFakeIndexedDb((_table, key) => readDelaysMs[key] ?? 0);
const database = await import('../../web/src/emulator/storage/database.ts');
const {
  changeSetting,
  copyGameSettings,
  DEFAULT_SETTINGS,
  hasOwnPreferences,
  loadGameSettings,
  loadSettings,
  setGameHasOwnSettings,
  settings,
} = await import('../../web/src/player/settings.ts');

const waitForDatabase = () => database.getUnchecked('kv', 'any key');
await waitForDatabase();
const keptValues = must(tables.get('kv'), 'the table kv');

function keepOnly(values: Record<string, unknown>): void {
  keptValues.clear();
  for (const [key, value] of Object.entries(values)) keptValues.set(key, value);
}

beforeEach(async () => {
  readDelaysMs = {};
  keepOnly({});
  await loadGameSettings(null);
  await loadSettings();
});

test('without anything kept, the defaults hold', () => assert.deepEqual({ ...settings }, DEFAULT_SETTINGS));

test('a change is kept, for all games or for one, by what it is about', async () => {
  await loadGameSettings('a');
  changeSetting('volume', 0.3);
  changeSetting('speed', 2);
  await waitForDatabase();
  assert.deepEqual(keptValues.get('settings'), { volume: 0.3 });
  assert.deepEqual(keptValues.get('settings/a'), { speed: 2 });
  await loadGameSettings('b');
  assert.equal(settings.speed, 1);
  assert.equal(settings.volume, 0.3);
  await loadGameSettings('a');
  assert.equal(settings.speed, 2);
});

test('a game can have settings of its own, and lose it again', async () => {
  await loadGameSettings('a');
  setGameHasOwnSettings(true);
  changeSetting('volume', 0.1);
  changeSetting('turn', 'cw');
  assert.ok(hasOwnPreferences());
  await loadGameSettings('b');
  assert.equal(settings.volume, DEFAULT_SETTINGS.volume);
  await loadGameSettings('a');
  assert.equal(settings.volume, 0.1);
  setGameHasOwnSettings(false);
  assert.equal(settings.volume, DEFAULT_SETTINGS.volume);
  assert.equal(settings.turn, 'cw', 'what describes the game stays');
});

test('what older versions kept is understood', async () => {
  keepOnly({ settings: { look: 'detail', tick: false, keypad: true } });
  await loadSettings();
  assert.deepEqual([settings.look, settings.tick, settings.keypad], [DEFAULT_SETTINGS.look, 0, 'all']);
});

test('every choice the settings offer is taken', async () => {
  const take = <K extends Setting>(name: K, ...choices: Settings[K][]) => {
    for (const choice of choices) {
      changeSetting(name, choice);
      assert.equal(settings[name], choice, name);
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
  keepOnly({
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
  await loadSettings();
  assert.deepEqual({ ...settings }, DEFAULT_SETTINGS);
  for (const game of ['a', 'b']) {
    await loadGameSettings(game);
    assert.equal(settings.volume, DEFAULT_SETTINGS.volume);
    assert.equal(settings.speed, 1);
  }
});

test('settings that come late do not replace those of the next game', async () => {
  keepOnly({ 'settings/a': { speed: 4 }, 'settings/b': { speed: 2 } });
  readDelaysMs = { 'settings/a': 40 };
  await Promise.all([loadGameSettings('a'), loadGameSettings('b')]);
  assert.equal(settings.speed, 2);
  await Promise.all([loadGameSettings('a'), loadGameSettings(null)]);
  assert.equal(settings.speed, 1);
});

test('the same game as another file begins with its preferences, not with what describes the file', async () => {
  keepOnly({ 'settings/a': { alone: true, volume: 0.2, screen: '96x65' } });
  await copyGameSettings('a', 'b');
  assert.deepEqual(keptValues.get('settings/b'), { alone: true, volume: 0.2 });
  keepOnly({ 'settings/a': { alone: true, volume: 0.2 }, 'settings/b': { speed: 2 } });
  await copyGameSettings('a', 'b');
  assert.deepEqual(keptValues.get('settings/b'), { speed: 2 });
});
