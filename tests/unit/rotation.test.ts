import assert from 'node:assert/strict';
import test from 'node:test';
import { turnedSize, turnPixels, toPhonePosition, toPhoneKey } from '../../web/src/emulator/player/rotation.ts';
import type { Bytes } from '../../web/src/shared/bytes.ts';

const toBytes = (...pixels: number[]) => new Uint8Array(new Uint32Array(pixels).buffer);
const toPixels = (bytes: Bytes) => [...new Uint32Array(bytes.buffer)];

test('a picture three wide and two high is turned', () => {
  const pixels = toBytes(1, 2, 3, 4, 5, 6);
  assert.deepEqual(turnedSize('ccw', 3, 2), [2, 3]);
  assert.deepEqual(turnedSize('', 3, 2), [3, 2]);
  assert.deepEqual(toPixels(turnPixels('ccw', pixels, 3, 2)), [3, 6, 2, 5, 1, 4]);
  assert.deepEqual(toPixels(turnPixels('cw', pixels, 3, 2)), [4, 1, 5, 2, 6, 3]);
});

test('one turn undoes the other', () => {
  const pixels = toBytes(...Array.from({ length: 35 }, (_, i) => i * 7919));
  assert.deepEqual(turnPixels('cw', turnPixels('ccw', pixels, 5, 7), 7, 5), pixels);
});

test('the array is used again where it fits', () => {
  const pixels = toBytes(1, 2);
  const out = new Uint8Array(8);
  assert.equal(turnPixels('cw', pixels, 2, 1, out), out);
  assert.notEqual(turnPixels('cw', pixels, 2, 1, new Uint8Array(4)).length, 4);
});

test('a touch finds the pixel that is under it', () => {
  const [width, height] = [5, 7];
  const [x, y] = [4, 1];
  for (const turn of ['ccw', 'cw', ''] as const) {
    const marked = Array.from({ length: width * height }, (_, i) => Number(i === y * width + x));
    const phonePixels = toBytes(...marked);
    const shownPixels = turn ? turnPixels(turn, phonePixels, width, height) : phonePixels;
    const [shownWidth, shownHeight] = turnedSize(turn, width, height);
    const markedAt = toPixels(shownPixels).indexOf(1);
    const touchX = ((markedAt % shownWidth) + 0.5) / shownWidth;
    const touchY = (Math.floor(markedAt / shownWidth) + 0.5) / shownHeight;
    const [phoneX, phoneY] = toPhonePosition(turn, touchX, touchY);
    assert.deepEqual([Math.floor(phoneX * width), Math.floor(phoneY * height)], [x, y], turn || 'upright');
  }
});

test('keys turn with the picture', () => {
  assert.deepEqual(
    (['up', 'right', 'down', 'left'] as const).map((key) => toPhoneKey('ccw', key)),
    ['right', 'down', 'left', 'up'],
  );
  assert.deepEqual(
    (['up', 'right', 'down', 'left'] as const).map((key) => toPhoneKey('cw', key)),
    ['left', 'up', 'right', 'down'],
  );
  assert.deepEqual(
    (['2', '1', '5', '0', 'fire'] as const).map((key) => toPhoneKey('ccw', key)),
    ['6', '3', '5', '0', 'fire'],
  );
  assert.equal(toPhoneKey('ccw', 'softl'), 'softr');
  assert.equal(toPhoneKey('cw', 'softr'), 'softl');
  assert.equal(toPhoneKey('', 'softl'), 'softl');
  assert.equal(toPhoneKey('ccw', '2', true), '2', 'digits that write stay what they are');
  assert.equal(toPhoneKey('ccw', 'up', true), 'right');
});
