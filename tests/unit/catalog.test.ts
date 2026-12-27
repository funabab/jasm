// The list of games: addresses, which people share and which must not change by accident, the
// order, the languages, and that a game is found by its address wherever it stands.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { address, key, letter, plain } from '../../web/src/emulator/games/game-addresses.ts';
import { List, edition, languages } from '../../web/src/emulator/games/catalog.ts';
import { card } from '../../web/src/build/share-picture-name.ts';
import { isListed } from '../../web/src/emulator/games/game.ts';
import type { Line, Listed } from '../../web/src/emulator/games/game.ts';
import { isRecord, isText, isTexts, listOf, recordOf } from '../../web/src/shared/guards.ts';
import type { Is } from '../../web/src/shared/guards.ts';
import { must } from '../../tools/lib/args.ts';
/** A file of web/catalog, read anew each time. */
function read<T>(f: string, is: Is<T>): T {
  const v: unknown = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../../web/catalog', f), 'utf8'));
  assert.ok(is(v), `${f} is not what this test reads`);
  return v;
}
const isLine = (v: unknown): v is Line => isRecord(v) && isListed({ ...v, slug: '' });
const isShown = recordOf<{ title: string; sum: string }>({ title: isText, sum: isText }, {});
const games = address(read('archive.json', recordOf<{ games: Line[] }>({ games: listOf(isLine) }, {})).games);

test('a name becomes an address', () => {
  assert.deepEqual(["Assassin's Creed", 'Pokémon: Red', '  Crazy -- Taxi!  ', '1 vs 100', 'Тетрис', '???'].map(plain), [
    'assassins-creed',
    'pokemon-red',
    'crazy-taxi',
    '1-vs-100',
    'тетрис',
    '',
  ]);
});
test('names stand in the order people expect', () => {
  assert.deepEqual(
    ['zuma', '1-vs-100', 'the-sims', 'snake-10', 'snake-9', 'sonic'].sort((a, b) => (key(a) < key(b) ? -1 : 1)),
    ['1-vs-100', 'the-sims', 'snake-9', 'snake-10', 'sonic', 'zuma'],
  );
  assert.deepEqual(['the-sims', '1-vs-100', 'zuma', 'тетрис'].map(letter), ['S', '#', 'Z', '#']);
});
test('a name that is taken gets its maker, then a number', () => {
  assert.deepEqual(
    address([
      { title: 'Chess' },
      { title: 'Chess', maker: 'Gameloft' },
      { title: 'Chess', maker: 'Gameloft' },
      { title: 'Chess' },
    ]).map((g) => g.slug),
    ['chess', 'chess-gameloft', 'chess-gameloft-2', 'chess-2'],
  );
});
test('every game of the list has an address of its own', () => {
  assert.equal(new Set(games.map((g) => g.slug)).size, games.length);
  assert.ok(games.every((g) => g.slug && !/[^\p{L}\p{N}-]/u.test(g.slug)));
});
test('the well-known games keep their addresses', () => {
  const at = Object.fromEntries(
    read('showcase.json', listOf(isShown)).map((s) => [s.title, games.find((g) => g.sum === s.sum)?.slug]),
  );
  assert.ok(Object.keys(at).length >= 5);
  for (const [title, slug] of Object.entries(at)) assert.equal(slug, plain(title), title);
});
test('a game has only fields the player knows', () => {
  const known = new Set([
    'title',
    'maker',
    'file',
    'size',
    'sum',
    'screen',
    'still',
    'attrs',
    'adult',
    'asks',
    'speaks',
    'in',
    'turn',
  ]);
  const strange = new Set<string>();
  const check = (g: Record<string, unknown>, name: string) => {
    const { screen, still, turn, speaks } = g;
    for (const k of Object.keys(g)) if (!known.has(k)) strange.add(k);
    assert.ok(isText(screen) && isText(still), name);
    assert.match(screen, /^\d{2,3}x\d{2,3}$/, name);
    assert.match(still, /^([a-z]\d+)?$/, name);
    for (const k of ['adult', 'asks']) assert.ok(g[k] === undefined || g[k] === true, `${name}: ${k}`);
    assert.ok(turn === undefined || turn === 'cw' || turn === 'ccw', name);
    assert.ok(
      speaks === undefined || (isTexts(speaks) && speaks.length && speaks.every((l) => /^[a-z]{2,3}$/.test(l))),
      name,
    );
  };
  // As it stands in the file: the guards of the site take out what is wrong.
  for (const g of read('archive.json', recordOf<{ games: Record<string, unknown>[] }>({ games: listOf(isRecord) }, {}))
    .games) {
    const { title, in: other = {} } = g;
    assert.ok(isText(title) && isRecord(other), String(title));
    check(g, title);
    for (const [l, e] of Object.entries(other)) {
      assert.ok(isRecord(e), `${title} (${l})`);
      check(e, `${title} (${l})`);
    }
  }
  assert.deepEqual([...strange], []);
});
test('the address looks the same with and without the name in another language', () => {
  // The language chosen for a game is kept under its address, and while only its name is known, that is made from the name.
  assert.deepEqual(
    games.filter((g) => g.in && plain(g.title) !== g.slug).map((g) => g.title),
    [],
  );
});

const bounce: Listed = {
  slug: 'bounce',
  title: 'Bounce',
  file: 'en.jar',
  sum: 'a',
  screen: '240x320',
  still: 'a1',
  turn: 'ccw',
  attrs: { A: '1' },
  in: {
    it: { title: 'Rimbalzo', file: 'it.jar', sum: 'b', screen: '128x160', still: '' },
    de: { file: 'de.jar', sum: 'c', screen: '240x320', still: 'a3', asks: true },
  },
};
test('another language brings its own file, and nothing of the first one', () => {
  const it = edition(bounce, 'it');
  assert.equal(it.title, 'Rimbalzo');
  assert.equal(it.sum, 'b');
  assert.equal(it.slug, 'bounce');
  assert.equal(it.still, '');
  assert.equal(it.turn, undefined);
  assert.equal(it.attrs, undefined);
  assert.equal(edition(bounce, 'sv').file, 'en.jar');
  assert.equal(edition(bounce, 'de').title, 'Bounce');
});
test('files that ask for the language are one choice', () => {
  assert.deepEqual(languages(bounce), [
    { language: 'en', all: ['en'], file: 'en.jar' },
    { language: 'it', all: ['it'], file: 'it.jar' },
    { language: 'de', all: ['de'], file: 'de.jar' },
  ]);
  assert.deepEqual(
    languages({ title: 'X', file: 'x', speaks: ['en', 'fr'], asks: true, in: { de: { file: 'x', asks: true } } }),
    [{ language: 'en', all: ['en', 'fr', 'de'], file: 'x' }],
  );
});
test('a game is found by its address, on whatever page it is', async () => {
  const all = games
    .map((g): [string, Listed] => [key(g.slug), g])
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([, g]) => g);
  const per = 100;
  const asked: number[] = [];
  Object.assign(globalThis, {
    fetch: async (u: URL) => {
      const p = +must(/(\d+)\.json$/.exec(u.href)?.[1], `the page in ${u.href}`);
      asked.push(p);
      return { ok: true, json: async () => all.slice(p * per, (p + 1) * per) };
    },
  });
  const l = new List(
    {
      version: 'v',
      total: all.length,
      per,
      base: 'b',
      letters: [],
      first: all.filter((_, i) => i % per === 0).map((g) => g.slug),
      popular: [],
    },
    new URL('https://site.test/catalog/'),
    { id: 'site', kind: 'catalog', name: '' },
  );
  for (const i of [0, 99, 100, 4711, all.length - 1]) {
    const one = must(all[i], `game ${i}`);
    const g = await l.find(one.slug);
    assert.equal(g?.nth, i);
    assert.equal(g?.sum, edition(one).sum);
  }
  assert.equal(await l.find('no-such-game-at-all'), undefined);
  assert.ok(asked.length <= 6, 'one page is fetched for each');
});
test('a share picture has another name when what it shows changes', () => {
  const g: Line = { title: 'A', file: 'a.jar', maker: 'B', sum: 'c', screen: '1x1', still: 'a1' };
  const one = card(g);
  const others: Partial<Line>[] = [
    { title: 'X' },
    { maker: 'X' },
    { sum: 'X' },
    { screen: '2x2' },
    { still: 'a2' },
    { adult: true },
    { turn: 'cw' },
  ];
  for (const o of others) assert.notEqual(card({ ...g, ...o }), one, Object.keys(o)[0]);
  assert.equal(card({ ...g, size: 5, speaks: ['de'] }), one);
  assert.equal(
    card({ ...g, adult: true }),
    card({ ...g, adult: true, still: 'a9' }),
    'the moment of an adult game is not in it',
  );
});
