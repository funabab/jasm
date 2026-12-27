import test from 'node:test';
import assert from 'node:assert/strict';
import { shape, spin, spot, keyed } from '../../web/src/emulator/player/rotation.ts';
import type { Bytes } from '../../web/src/emulator/machine/machine.ts';
const dots = (...n: number[]) => new Uint8Array(new Uint32Array(n).buffer);
const back = (b: Bytes) => [...new Uint32Array(b.buffer)];

test('a picture three wide and two high is turned', () => {
  const px = dots(1, 2, 3, 4, 5, 6); // 1 2 3 over 4 5 6
  assert.deepEqual(shape('ccw', 3, 2), [2, 3]);
  assert.deepEqual(shape('', 3, 2), [3, 2]);
  assert.deepEqual(back(spin('ccw', px, 3, 2)), [3, 6, 2, 5, 1, 4]);
  assert.deepEqual(back(spin('cw', px, 3, 2)), [4, 1, 5, 2, 6, 3]);
});
test('one turn undoes the other', () => {
  const px = dots(...Array.from({ length: 35 }, (_, i) => i * 7919));
  assert.deepEqual(spin('cw', spin('ccw', px, 5, 7), 7, 5), px);
});
test('the array is used again where it fits', () => {
  const px = dots(1, 2);
  const out = new Uint8Array(8);
  assert.equal(spin('cw', px, 2, 1, out), out);
  assert.notEqual(spin('cw', px, 2, 1, new Uint8Array(4)).length, 4);
});
test('a touch finds the dot that is under it', () => {
  // The dot at the phone's (4, 1) of 5 by 7, looked up where it is shown.
  for (const turn of ['ccw', 'cw', ''] as const) {
    const w = 5;
    const h = 7;
    const px = new Uint8Array(w * h * 4);
    new Uint32Array(px.buffer)[1 * w + 4] = 1;
    const seen = back(turn ? spin(turn, px, w, h) : px);
    const [W] = shape(turn, w, h);
    const i = seen.indexOf(1);
    const H = (w * h) / W;
    const [x, y] = spot(turn, ((i % W) + 0.5) / W, (Math.floor(i / W) + 0.5) / H);
    assert.deepEqual([Math.floor(x * w), Math.floor(y * h)], [4, 1], turn || 'upright');
  }
});
test('keys turn with the picture', () => {
  assert.deepEqual(
    (['up', 'right', 'down', 'left'] as const).map((k) => keyed('ccw', k)),
    ['right', 'down', 'left', 'up'],
  );
  assert.deepEqual(
    (['up', 'right', 'down', 'left'] as const).map((k) => keyed('cw', k)),
    ['left', 'up', 'right', 'down'],
  );
  assert.deepEqual(
    (['2', '1', '5', '0', 'fire'] as const).map((k) => keyed('ccw', k)),
    ['6', '3', '5', '0', 'fire'],
  );
  assert.equal(keyed('ccw', 'softl'), 'softr');
  assert.equal(keyed('cw', 'softr'), 'softl');
  assert.equal(keyed('', 'softl'), 'softl');
  assert.equal(keyed('ccw', '2', true), '2', 'digits that write stay what they are');
  assert.equal(keyed('ccw', 'up', true), 'right');
});
