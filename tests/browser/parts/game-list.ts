import type { Page } from 'playwright-core';
import { must } from '../../../tools/lib/args.ts';
import { isCatalogIndex } from '../../../web/src/emulator/games/catalog.ts';
import type { CatalogIndex } from '../../../web/src/emulator/games/catalog.ts';
import { WIDE } from '../browsers.ts';
import { part } from '../runner.ts';
import { redRoute, redRouteFingerprint } from '../test-files.ts';
import { eventually } from '../visitor.ts';
import type { Visitor } from '../visitor.ts';

export async function readListInPage(page: Page): Promise<CatalogIndex> {
  const index: unknown = JSON.parse(must(await page.textContent('#list'), 'the list in the page'));
  if (!isCatalogIndex(index)) throw new Error('the list in the page is not what was expected');
  return index;
}

async function openLibraryAt(visitor: Visitor, position: number): Promise<void> {
  await visitor.evaluate(
    (nth) => sessionStorage.setItem('jasm.at', JSON.stringify({ nth, section: 'All games' })),
    position,
  );
  await visitor.reload();
}

const waitForLibrary = (visitor: Visitor) => visitor.waitForSelector('html.ready #go');
const chosenTitle = (visitor: Visitor) => visitor.textOf('#name');

async function titlesAlongTheShelf(visitor: Visitor, count: number): Promise<string[]> {
  const titles: string[] = [];
  while (titles.length < count) {
    const title = await chosenTitle(visitor);
    titles.push(title);
    await visitor.keyboard.press('ArrowRight');
    await visitor.until((before) => !['', before].includes(el('#name').textContent.trim()), title, 2000);
  }
  return titles;
}

const titlesInTheList = (visitor: Visitor, { version }: CatalogIndex, from: number, count: number) =>
  visitor.evaluate(
    async ({ version, from, count }) => {
      const { isRecord, isStringList } = await import('/raw/src/shared/guards.ts');
      const names: unknown = await (await fetch(`/catalog/${version}/names.json`)).json();
      if (!isRecord(names) || !isStringList(names.titles)) throw new Error('names.json has no titles');
      return names.titles.slice(from, from + count);
    },
    { version, from, count },
  );

const makerWithFewGames = (visitor: Visitor, { version }: CatalogIndex) =>
  visitor.evaluate(async (version) => {
    const { isNumber, isRecord, isStringList, listOf } = await import('/raw/src/shared/guards.ts');
    const names: unknown = await (await fetch(`/catalog/${version}/names.json`)).json();
    if (!isRecord(names) || !isStringList(names.makers) || !listOf(isNumber)(names.by))
      throw new Error('names.json has no makers');
    const { makers, by } = names;
    for (const [index, name] of makers.entries()) {
      const games = by.filter((maker) => maker === index).length;
      if (games > 7 && games < 30 && /^[A-Z][a-z]{6,}$/.test(name)) return { name, games };
    }
    throw new Error('no maker has few games');
  }, version);

async function openMaker(visitor: Visitor, name: string): Promise<boolean> {
  await visitor.keyboard.press('/');
  await visitor.fill('#q', name);
  await visitor.until((name) => document.querySelector('#hits li')?.textContent.startsWith(name), name);
  await visitor.click('#hits li');
  return visitor.until((name) => el('.top nav').textContent.includes(name), name);
}

export const gameListParts = [
  part('list', { ...WIDE, serviceWorkers: 'block' }, async (visitor, check, context) => {
    const { archive } = visitor;
    await visitor.openLibrary();
    const index = await readListInPage(visitor);
    const pageCount = index.first.length;
    check(
      `at first almost nothing of the list is fetched (${archive.listPagesRequested} of ${pageCount} pages)`,
      archive.listPagesRequested <= 2 && index.total > 1000,
    );

    await visitor.click('.top nav .word >> text=All games');
    await visitor.until(() => /^(#|[A-Z0-9])/i.test(el('#name').textContent.trim()));
    for (let i = 0; i < 12; i++) await visitor.keyboard.press('PageDown', { delay: 30 });
    check(
      'Page Down leads from letter to letter',
      await visitor.until(() => /^[KLM]/i.test(el('#name').textContent.trim().replace(/^the /i, ''))),
    );
    check(
      `only pages near the way there were fetched (${archive.listPagesRequested} of ${pageCount})`,
      archive.listPagesRequested <= 26 && (await visitor.until(() => els('.board').length >= 7)),
    );
    const titleBeforeReload = await chosenTitle(visitor);
    await visitor.reload();
    await waitForLibrary(visitor);
    check('a reload stands at the same game', (await chosenTitle(visitor)) === titleBeforeReload);

    const nearEndOfPage = index.per * 3 - 4;
    await openLibraryAt(visitor, nearEndOfPage);
    await waitForLibrary(visitor);
    const shown = await titlesAlongTheShelf(visitor, 8);
    const expected = await titlesInTheList(visitor, index, nearEndOfPage, 8);
    check('no game is missing or twice where two pages of the list meet', shown.join('|') === expected.join('|'));

    await checkSearch(visitor, check);

    const smallMaker = await makerWithFewGames(visitor, index);
    check(`the search leads to a maker (${smallMaker.name})`, await openMaker(visitor, smallMaker.name));
    const itsTitles = new Set(await titlesAlongTheShelf(visitor, smallMaker.games));
    check(`whose shelf holds all its games (${itsTitles.size})`, itsTitles.size === smallMaker.games);
    await visitor.keyboard.press('Escape');
    await visitor.until((name) => !el('.top nav').textContent.includes(name), smallMaker.name);

    await openMaker(visitor, 'Gameloft');
    await visitor.saveShot('maker');
    for (let i = 0; i < 9; i++) await visitor.keyboard.press('ArrowRight');
    check(
      'the shelf of a large maker has only its own games',
      await visitor.until(() => /Gameloft/.test(el('#sub').textContent) && el('#name').textContent.trim()),
    );
    const titleAtMaker = await chosenTitle(visitor);
    await visitor.keyboard.press('Escape');
    check(
      'the way back from there stands at the same game',
      await eventually(
        async () => (await chosenTitle(visitor)) === titleAtMaker && !/Gameloft/.test(await visitor.textOf('.top nav')),
      ),
    );

    visitor.mayMissFiles = true;
    const pageOfOldList = pageCount - 3;
    await context.route(`**/catalog/*/${pageOfOldList}.json`, (route) => route.fulfill({ status: 404 }));
    await openLibraryAt(visitor, pageOfOldList * index.per + 50);
    check(
      'when the site has a newer list than the open page, that one is offered',
      await visitor.until(() => /newer list/.test(el('#sub').textContent)),
    );
  }),

  part('shared', WIDE, async (visitor, check) => {
    const release = visitor.archive.holdAnswers();
    await visitor.visit('/raw/');
    const outcomes = visitor.evaluate(
      async ({ size, sum }) => {
        const { findPreview } = await import('/raw/src/emulator/discovery/preview-finder.ts');
        const base = 'https://archive.org/download/x/';
        const game = (name: string): Parameters<typeof findPreview>[0] => ({
          id: `site/${name}`,
          source: { kind: 'catalog', id: 'site', name: 'site', base },
          file: base + name,
          title: 'A',
          size,
          sum,
          screen: '240x320',
        });
        const outcomeOf = (search: ReturnType<typeof findPreview>) =>
          search.then(
            (note) => note.kind ?? 'nothing',
            (e: unknown) => (e instanceof Error ? e.name : String(e)),
          );
        const cover = new AbortController();
        const alreadyGone = AbortSignal.abort();
        const ofCover = outcomeOf(findPreview(game('a.jar'), { signal: cover.signal }));
        const ofPreview = outcomeOf(findPreview(game('a.jar'), { signal: new AbortController().signal }));
        cover.abort();
        const ofUnwanted = outcomeOf(findPreview(game('b.jar'), { signal: alreadyGone }));
        return Promise.all([ofCover, ofPreview, ofUnwanted]);
      },
      { size: redRoute.length, sum: redRouteFingerprint },
    );
    await eventually(async () => visitor.archive.requestedFiles.length > 0);
    release();
    const [cover, preview, unwanted] = await outcomes;
    check(`a cover that is no longer wanted stops waiting (${cover})`, cover === 'AbortError');
    check(
      `the preview of the same game still gets its picture (${preview})`,
      ['play', 'moving', 'title'].includes(preview),
    );
    check('nobody looks for a picture that was given up before', unwanted === 'AbortError');
  }),
];

async function checkSearch(visitor: Visitor, check: (whatHolds: string, holds: unknown) => void): Promise<void> {
  await visitor.keyboard.press('/');
  await visitor.waitForSelector('#hits li [aria-selected=true], #hits [aria-selected=true]');
  await visitor.mouse.move(700, 600);
  await visitor.mouse.move(700, 610);
  const chosenRow = () => visitor.evaluate(() => Number(el('#hits [aria-selected=true]').id.slice(3)));
  const firstRow = await chosenRow();
  let timesOutOfSight = 0;
  for (const [key, times] of [
    ['ArrowDown', 14],
    ['ArrowUp', 9],
  ] as const)
    for (let i = 0; i < times; i++) {
      await visitor.keyboard.press(key, { delay: 25 });
      if (!(await visitor.chosenResultIsInSight())) timesOutOfSight++;
    }
  check(
    `arrow keys lead through the results in sight, whatever the mouse rests on (${timesOutOfSight} times out of it)`,
    !timesOutOfSight && (await chosenRow()) === firstRow + 5,
  );
  await visitor.saveShot('in-sight');
  await visitor.keyboard.press('Escape');

  for (const [typed, title] of [
    ['bouncetales', /Bounce Tales/],
    ['assasins cred', /Assassin/],
    ['colin mcrea', /Colin McRae/],
    ['prnce persia', /Prince of Persia/],
  ] as const)
    check(`“${typed}” finds ${title.source}`, await visitor.findGame(typed, title));

  await visitor.keyboard.press('/');
  await visitor.fill('#q', 'qqqqqqqq');
  check(
    'the search says when there is no such game',
    await visitor.until(() => /No game is called/.test(el('#none').textContent)),
  );
  for (const nameOfObjectProperty of ['constructor', '__proto__']) {
    await visitor.fill('#q', nameOfObjectProperty);
    check(
      `“${nameOfObjectProperty}” is a word like any other`,
      await visitor.until(() => {
        const answer = el('#none').textContent;
        return document.querySelector('#hits li') || (/No game is called/.test(answer) && !/qqqq/.test(answer));
      }),
    );
    await visitor.fill('#q', 'qqqqqqqq');
    await visitor.until(() => /qqqq/.test(el('#none').textContent));
  }
  await visitor.keyboard.press('Escape');
}
