import assert from 'node:assert/strict';
import test from 'node:test';
import { FACES } from '../../web/src/player/library/cover-fonts.ts';
import { paintCover } from '../../web/src/player/library/covers.ts';
import type { CoverSubject } from '../../web/src/player/library/covers.ts';

test('every game gets a cover, whatever its name', () => {
  const withPlainCanvas: {
    paintCover(subject: CoverSubject, canvas: object, width: number, height: number): string;
  } = { paintCover };
  const canvas = { getContext: () => ({ fillRect() {} }) };
  for (const title of ['Snake', 'Чёрный - Белый', '- : -', '::', '...', '!', '', undefined, 'A'.repeat(300)])
    assert.match(withPlainCanvas.paintCover({ title, maker: 'x' }, canvas, 90, 120), /^[a-z]+$/, title);
});

test('every letter of a cover font has the height of its font and rows of one length', () => {
  for (const { glyphs, height } of FACES)
    for (const [letter, rows] of Object.entries(glyphs)) {
      assert.equal(rows.length, height, letter);
      assert.equal(new Set(rows.map((row) => row.length)).size, 1, letter);
    }
});
