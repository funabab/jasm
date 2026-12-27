import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { must } from '../../tools/lib/args.ts';
import { inRoot } from '../../tools/lib/paths.ts';
import { Catalog } from '../../web/src/emulator/games/catalog.ts';
import { assignSlugs, slugify, slugSortKey } from '../../web/src/emulator/games/game-addresses.ts';
import { editionFor } from '../../web/src/emulator/games/game-languages.ts';
import { isPublishedEntry } from '../../web/src/emulator/games/game.ts';
import type { CatalogEntry } from '../../web/src/emulator/games/game.ts';
import { isRecord, isString, isStringList, listOf, recordOf } from '../../web/src/shared/guards.ts';
import type { Guard } from '../../web/src/shared/guards.ts';

const KNOWN_FIELDS = new Set([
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
const GAMES_PER_PAGE = 100;

function readCatalogFile<T>(name: string, isExpected: Guard<T>): T {
  const content: unknown = JSON.parse(fs.readFileSync(inRoot('web/catalog', name), 'utf8'));
  assert.ok(isExpected(content), `${name} is not what this test reads`);
  return content;
}

const isCatalogEntry = (value: unknown): value is CatalogEntry =>
  isRecord(value) && isPublishedEntry({ ...value, slug: '' });
const isShowcaseEntry = recordOf<{ title: string; sum: string }>({ title: isString, sum: isString }, {});
const uncheckedGames = readCatalogFile(
  'archive.json',
  recordOf<{ games: Record<string, unknown>[] }>({ games: listOf(isRecord) }, {}),
).games;
const areCatalogEntries = listOf(isCatalogEntry);
assert.ok(areCatalogEntries(uncheckedGames), 'archive.json has something that is no game');
const games = assignSlugs(uncheckedGames);

test('every game of the list has an address of its own', () => {
  assert.equal(new Set(games.map(({ slug }) => slug)).size, games.length);
  assert.ok(games.every(({ slug }) => slug && !/[^\p{L}\p{N}-]/u.test(slug)));
});

test('the well-known games keep their addresses', () => {
  const showcase = readCatalogFile('showcase.json', listOf(isShowcaseEntry));
  assert.ok(showcase.length >= 5);
  for (const { title, sum } of showcase)
    assert.equal(games.find((game) => game.sum === sum)?.slug, slugify(title), title);
});

function checkFields(entry: Record<string, unknown>, name: string): void {
  const { screen, still, turn, speaks, adult, asks } = entry;
  for (const field of Object.keys(entry)) assert.ok(KNOWN_FIELDS.has(field), `${name}: ${field}`);
  assert.ok(isString(screen) && isString(still), name);
  assert.match(screen, /^\d{2,3}x\d{2,3}$/, name);
  assert.match(still, /^([a-z]\d+)?$/, name);
  assert.ok(adult === undefined || adult === true, `${name}: adult`);
  assert.ok(asks === undefined || asks === true, `${name}: asks`);
  assert.ok(turn === undefined || turn === 'cw' || turn === 'ccw', `${name}: turn`);
  const isLanguageList = isStringList(speaks) && speaks.length && speaks.every((code) => /^[a-z]{2,3}$/.test(code));
  assert.ok(speaks === undefined || isLanguageList, `${name}: speaks`);
}

test('a game has only fields the player knows', () => {
  for (const game of uncheckedGames) {
    const { title, in: editions = {} } = game;
    assert.ok(isString(title) && isRecord(editions), String(title));
    checkFields(game, title);
    for (const [language, edition] of Object.entries(editions)) {
      const name = `${title} (${language})`;
      assert.ok(isRecord(edition), name);
      checkFields(edition, name);
    }
  }
});

test('a game with several languages has the address its name alone gives, under which the choice is kept', () => {
  assert.deepEqual(
    games.filter((game) => game.in && slugify(game.title) !== game.slug).map(({ title }) => title),
    [],
  );
});

test('a game is found by its address, on whatever page it is', async (t) => {
  const sorted = games
    .map((game) => ({ game, sortKey: slugSortKey(game.slug) }))
    .sort((a, b) => (a.sortKey < b.sortKey ? -1 : 1))
    .map(({ game }) => game);
  const pagesFetched: number[] = [];
  t.mock.method(globalThis, 'fetch', async (url: URL) => {
    const page = Number(must(/(\d+)\.json$/.exec(url.href)?.[1], `the page in ${url.href}`));
    pagesFetched.push(page);
    return Response.json(sorted.slice(page * GAMES_PER_PAGE, (page + 1) * GAMES_PER_PAGE));
  });
  const catalog = new Catalog(
    {
      version: 'v',
      total: sorted.length,
      per: GAMES_PER_PAGE,
      base: 'b',
      letters: [],
      first: sorted.filter((_game, i) => i % GAMES_PER_PAGE === 0).map(({ slug }) => slug),
      popular: [],
    },
    new URL('https://site.test/catalog/'),
    { id: 'site', kind: 'catalog', name: '' },
  );
  for (const position of [0, 99, 100, 4711, sorted.length - 1]) {
    const expected = must(sorted[position], `game ${position}`);
    const found = await catalog.findBySlug(expected.slug);
    assert.equal(found?.position, position);
    assert.equal(found?.sum, editionFor(expected).sum);
  }
  assert.equal(await catalog.findBySlug('no-such-game-at-all'), undefined);
  assert.ok(pagesFetched.length <= 6, 'one page is fetched for each');
});
