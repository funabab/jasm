import assert from 'node:assert/strict';
import test from 'node:test';
import { Keeper } from '../../sdk/src/player/keeper.ts';
import { SettingChoices } from '../../sdk/src/player/settings/choices.ts';
import { DEFAULT_SETTINGS, invalidNames, validSettings } from '../../sdk/src/player/settings/values.ts';
import type { JasmStorage } from '../../sdk/src/types.ts';

const toBytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));

function storageWith(values: Record<string, unknown>) {
  const kept = new Map(Object.entries(values).map(([key, value]) => [key, toBytes(value)]));
  const storage: JasmStorage = {
    load: async (key) => kept.get(key),
    save: async (key, value) => void kept.set(key, new Uint8Array(value)),
    remove: async (key) => void kept.delete(key),
    list: async (prefix) => [...kept.keys()].filter((key) => key.startsWith(prefix)),
  };
  const read = (key: string): unknown => JSON.parse(new TextDecoder().decode(kept.get(key) ?? toBytes(null)));
  return { storage, read };
}

test('what the developer sets holds until the visitor chooses', () => {
  const choices = new SettingChoices({ volume: 0.3, size: 'whole' });
  assert.deepEqual(choices.current, { ...DEFAULT_SETTINGS, volume: 0.3, size: 'whole' });
  assert.deepEqual(choices.choose({ volume: 0.5 }), ['volume']);
  assert.deepEqual(choices.changePreset({ volume: 0.3, size: 'small' }), ['size']);
  assert.equal(choices.current.volume, 0.5);
  choices.changePreset({ volume: 0.1, size: 'small' });
  assert.equal(choices.current.volume, 0.1);
});

test('settings of one game go when another is opened', () => {
  const choices = new SettingChoices();
  choices.choose({ turn: 'left', muted: true });
  assert.deepEqual(choices.forgetGame(), ['turn']);
  assert.equal(choices.current.muted, true);
});

test('a choice made before a game is opened leaves the kept ones alone', async () => {
  const { storage, read } = storageWith({ settings: { upscaler: 'xbr', volume: 0.2 } });
  const keeper = new Keeper(storage);
  const choices = new SettingChoices();
  await choices.save(null, choices.choose({ muted: true }), keeper);
  assert.deepEqual(read('settings'), { upscaler: 'xbr', volume: 0.2, muted: true });
  await choices.loadFor('a', keeper);
  assert.equal(choices.current.muted, true);
  assert.equal(choices.current.volume, 0.2);
});

test('two players of one page keep the choices of both', async () => {
  const { storage, read } = storageWith({});
  const players = [new SettingChoices(), new SettingChoices()];
  const [first, second] = players.map((choices) => ({ choices, keeper: new Keeper(storage) }));
  assert.ok(first && second);
  await first.choices.save('a', first.choices.choose({ size: 'whole', speed: 2 }), first.keeper);
  await second.choices.save('b', second.choices.choose({ muted: true }), second.keeper);
  assert.deepEqual(read('settings'), { size: 'whole', muted: true });
  assert.deepEqual(read('a/settings'), { speed: 2 });
});

test('quick changes are all kept', async () => {
  const { storage, read } = storageWith({});
  const keeper = new Keeper(storage);
  const choices = new SettingChoices();
  const volumes = [0.1, 0.2, 0.3, 0.4];
  await Promise.all(volumes.map((volume) => choices.save('a', choices.choose({ volume, turn: 'left' }), keeper)));
  await choices.save('a', choices.choose({ muted: true }), keeper);
  assert.deepEqual(read('settings'), { volume: 0.4, muted: true });
  assert.deepEqual(read('a/settings'), { turn: 'left' });
});

test('values it does not know are named and left out', () => {
  assert.deepEqual(validSettings({ volume: 7, size: 'fill', screen: '240x320', speeed: 1 }), {
    size: 'fill',
    screen: '240x320',
  });
  assert.deepEqual(invalidNames({ volume: 7, size: 'fill', speeed: 1, turn: undefined }), ['volume', 'speeed']);
  assert.deepEqual(validSettings('nonsense'), {});
});
