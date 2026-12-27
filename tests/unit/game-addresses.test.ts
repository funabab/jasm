import assert from 'node:assert/strict';
import test from 'node:test';
import { assignSlugs, slugify, slugInitial, slugSortKey } from '../../web/src/emulator/games/game-addresses.ts';

test('a name becomes an address', () => {
  assert.deepEqual(
    ["Assassin's Creed", 'Pokémon: Red', '  Crazy -- Taxi!  ', '1 vs 100', 'Тетрис', '???'].map(slugify),
    ['assassins-creed', 'pokemon-red', 'crazy-taxi', '1-vs-100', 'тетрис', ''],
  );
});

test('names stand in the order people expect', () => {
  assert.deepEqual(
    ['zuma', '1-vs-100', 'the-sims', 'snake-10', 'snake-9', 'sonic'].sort((a, b) =>
      slugSortKey(a) < slugSortKey(b) ? -1 : 1,
    ),
    ['1-vs-100', 'the-sims', 'snake-9', 'snake-10', 'sonic', 'zuma'],
  );
  assert.deepEqual(['the-sims', '1-vs-100', 'zuma', 'тетрис'].map(slugInitial), ['S', '#', 'Z', '#']);
});

test('a name that is taken gets its maker, then a number', () => {
  assert.deepEqual(
    assignSlugs([
      { title: 'Chess' },
      { title: 'Chess', maker: 'Gameloft' },
      { title: 'Chess', maker: 'Gameloft' },
      { title: 'Chess' },
    ]).map(({ slug }) => slug),
    ['chess', 'chess-gameloft', 'chess-gameloft-2', 'chess-2'],
  );
});
