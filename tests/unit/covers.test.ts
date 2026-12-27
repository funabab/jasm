import assert from 'node:assert/strict';
import test from 'node:test';
import { painted } from '../../web/src/player/library/covers.ts';
import type { Facts } from '../../web/src/player/library/covers.ts';

test('every game gets a cover, whatever its name', () => {
  const withPlainCanvas: { painted(facts: Facts, canvas: object, width: number, height: number): string } = { painted };
  const canvas = { getContext: () => ({ fillRect() {} }) };
  for (const title of ['Snake', 'Чёрный - Белый', '- : -', '::', '...', '!', '', undefined, 'A'.repeat(300)])
    assert.match(withPlainCanvas.painted({ title, maker: 'x' }, canvas, 90, 120), /^[a-z]+$/, title);
});
