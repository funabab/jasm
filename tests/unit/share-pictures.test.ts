import assert from 'node:assert/strict';
import test from 'node:test';
import { sharePictureName } from '../../web/src/build/share-picture-name.ts';
import type { CatalogEntry } from '../../web/src/emulator/games/game.ts';

test('a share picture has another name when what it shows changes', () => {
  const game: CatalogEntry = { title: 'A', file: 'a.jar', maker: 'B', sum: 'c', screen: '1x1', still: 'a1' };
  const name = sharePictureName(game);
  const visibleChanges: Partial<CatalogEntry>[] = [
    { title: 'X' },
    { maker: 'X' },
    { sum: 'X' },
    { screen: '2x2' },
    { still: 'a2' },
    { adult: true },
    { turn: 'cw' },
  ];
  for (const change of visibleChanges)
    assert.notEqual(sharePictureName({ ...game, ...change }), name, Object.keys(change)[0]);
  assert.equal(sharePictureName({ ...game, size: 5, speaks: ['de'] }), name);
  assert.equal(
    sharePictureName({ ...game, adult: true }),
    sharePictureName({ ...game, adult: true, still: 'a9' }),
    'the moment of an adult game is not in it',
  );
});
