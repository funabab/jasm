import assert from 'node:assert/strict';
import test from 'node:test';
import { readItem, writeItem } from '../../web/src/emulator/storage/web-storage.ts';
import { isRecord, isStringList } from '../../web/src/shared/guards.ts';
import { fakeWebStorage } from './browser-storage.ts';

test('text that was kept is read only if it is what it should be', () => {
  const storage = fakeWebStorage({ good: '{"a":1}', cut: '{"a":', list: '["x"]', mixed: '["x",1]', none: 'null' });
  const open = () => storage;
  assert.deepEqual(readItem(open, 'good', isRecord), { a: 1 });
  for (const key of ['cut', 'list', 'none', 'missing']) assert.equal(readItem(open, key, isRecord), undefined, key);
  assert.deepEqual(readItem(open, 'list', isStringList), ['x']);
  assert.equal(readItem(open, 'mixed', isStringList), undefined);
  assert.ok(writeItem(open, 'new', [1]));
  assert.equal(storage.all.get('new'), '[1]');
});

test('a browser that keeps nothing is no error', () => {
  const openRefusing = () => fakeWebStorage({}, true);
  const refuseToOpen = () => {
    throw new Error('refused');
  };
  assert.equal(readItem(openRefusing, 'a', isRecord), undefined);
  assert.equal(writeItem(openRefusing, 'a', 1), false);
  assert.equal(readItem(refuseToOpen, 'a', isRecord), undefined);
});
