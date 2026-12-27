import assert from 'node:assert/strict';
import test from 'node:test';
import { parseKeys, TAP_MS } from '../../web/src/emulator/discovery/game-opening.ts';
import {
  DEFAULT_CONTROLLER,
  DEFAULT_KEYBOARD,
  KEY_CODES,
  KeyPresser,
  PHONE_KEYS,
} from '../../web/src/emulator/player/keys.ts';

test('a key goes up when the last finger lets go', () => {
  const events: string[] = [];
  const presser = new KeyPresser((key, isDown) => events.push(key + (isDown ? '+' : '-')));
  presser.set('up', 'a', true);
  presser.set('up', 'b', true);
  presser.set('up', 'a', false);
  assert.deepEqual(events, ['up+']);
  presser.set('up', 'b', false);
  presser.set('5', 'a', true);
  presser.releaseAll();
  presser.releaseAll();
  assert.deepEqual(events, ['up+', 'up-', '5+', '5-']);
});
test('keyboard and controller press only keys there are', () => {
  const known = new Set([...PHONE_KEYS, 'pause', 'keep']);
  for (const action of [...Object.values(DEFAULT_KEYBOARD), ...Object.values(DEFAULT_CONTROLLER)])
    assert.ok(known.has(action), action);
  assert.equal(KEY_CODES.softl, -6);
});

test('an opening is written as presses', () =>
  assert.deepEqual(parseKeys('200:d-4 100:-5 900:u-4 150:53'), [
    [100, -5, true],
    [150, 53, true],
    [100 + TAP_MS, -5, false],
    [200, -4, true],
    [150 + TAP_MS, 53, false],
    [900, -4, false],
  ]));
