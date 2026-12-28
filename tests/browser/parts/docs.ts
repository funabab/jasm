import fs from 'node:fs';
import { inRoot } from '../../../tools/lib/paths.ts';
import { CHAPTERS, folderOfPage } from '../../../web/src/docs/contents.ts';
import type { Check } from '../../lib/checklist.ts';
import { PHONE, WIDE } from '../browsers.ts';
import { part } from '../runner.ts';
import type { Visitor } from '../visitor.ts';

const PAGES = CHAPTERS.flatMap(({ pages }) => pages);
const isSuch = (visitor: Visitor, selector: string) =>
  visitor.waitForSelector(selector).then(
    () => true,
    () => false,
  );

async function checkSearch(visitor: Visitor, check: Check): Promise<void> {
  await visitor.until(() => document.querySelector('html.js'));
  await visitor.keyboard.press('/');
  await visitor.keyboard.type('gamId');
  const isFound = await visitor.until(() => /gameId/.test(document.querySelector('#found li b')?.textContent ?? ''));
  await visitor.saveShot('search');
  await visitor.keyboard.press('Enter');
  check(
    'the search forgives a slip and Enter opens the first',
    isFound && (await isAt(visitor, '/docs/options/#gameid')),
  );
  await visitor.until(() => document.querySelector('html.js'));
  await visitor.keyboard.press('ControlOrMeta+k');
  await visitor.keyboard.type('zzzz');
  check('it says when there is nothing', await visitor.until(() => el('.search-notice').textContent.includes('zzzz')));
  await visitor.keyboard.press('Escape');
  check('and Escape closes it', await visitor.until(() => !el('#search', HTMLDialogElement).open));
}

const isAt = (visitor: Visitor, address: string) =>
  visitor.until((address) => location.href.endsWith(address), address);

async function checkCode(visitor: Visitor, check: Check): Promise<void> {
  const shown = () =>
    visitor.evaluate(() =>
      els('figure:not([hidden])')
        .map(({ dataset }) => dataset.tab)
        .join(),
    );
  await visitor.visit('/docs/quick-start/');
  await visitor.click('.tab-bar >> text=Vue');
  check('a tab shows its code', (await shown()) === 'npm,Vue');
  await visitor.keyboard.press('ArrowRight');
  check('the arrow keys change tabs', (await shown()) === 'npm,Svelte');
  await visitor.reload();
  check(
    'the framework is remembered',
    (await visitor.until(() => document.querySelector('.tab-bar'))) && (await shown()) === 'npm,Svelte',
  );
  await visitor.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await visitor.click('figure:not([hidden]) .copy');
  const copied = await visitor.until(() => el('figure:not([hidden]) .copy').textContent === 'Copied');
  check(
    'Copy takes the code',
    copied && (await visitor.evaluate(() => navigator.clipboard.readText())) === 'npm install jasm-player',
  );
}

async function checkLivePlayers(visitor: Visitor, check: Check): Promise<void> {
  await visitor.visit('/docs/styling/');
  await visitor.click('.live >> text=Play');
  check('the game in the page plays', await isSuch(visitor, '.live .jasm[data-state=running]'));
  const radius = () => visitor.evaluate(() => getComputedStyle(el('.live .jasm-screen')).borderRadius);
  const before = await radius();
  await visitor.click('.live >> text=Toy shop');
  const withLook = await radius();
  await visitor.fill('.live textarea', '.jasm-screen { border-radius: 3px }');
  check('the looks and what is typed change it', before === '8px' && withLook === '20px' && (await radius()) === '3px');
  await visitor.saveShot('looks');
  await visitor.visit('/docs/own-controls/');
  await visitor.click('.live-controls >> text=Play');
  check('buttons of the page work it', await visitor.until(() => el('.live-controls p').textContent === 'running'));
  await visitor.click('.live-controls >> text=Pause');
  check('both ways', await visitor.until(() => el('.live-controls p').textContent === 'paused'));
}

export const docsParts = [
  part('docs', { ...WIDE, serviceWorkers: 'block' }, async (visitor, check) => {
    await visitor.visit('/');
    await visitor.click('.developers >> text=Read the docs');
    check('the landing page leads there', await isAt(visitor, '/docs/'));
    await checkSearch(visitor, check);
    await checkCode(visitor, check);
    await checkLivePlayers(visitor, check);
  }),
  part('docs on a phone', { ...PHONE, serviceWorkers: 'block' }, async (visitor, check) => {
    await visitor.visit('/docs/');
    await visitor.tap('.menu-open');
    await visitor.tap('.menu >> text=Troubleshooting');
    check('the menu leads to a page', await isAt(visitor, '/docs/troubleshooting/'));
    const wide: string[] = [];
    for (const name of PAGES) {
      await visitor.visit(`/docs/${folderOfPage(name)}`);
      await visitor.until(() => document.querySelector('html.js'));
      if (await visitor.evaluate(() => document.documentElement.scrollWidth > innerWidth)) wide.push(name);
    }
    check(['no page is wider than the screen', ...wide].join(' '), !wide.length);
  }),
  part('docs in Safari', { ...WIDE, usesSafari: true, serviceWorkers: 'block' }, async (visitor, check) => {
    await visitor.visit('/docs/');
    await visitor.click('.live >> text=Play');
    check('the game in the page plays', await isSuch(visitor, '.live .jasm[data-state=running]'));
    await visitor.click('.bar-open');
    await visitor.keyboard.type('angular');
    check(
      'the search finds',
      await visitor.until(() => /Angular/.test(document.querySelector('#found li')?.textContent ?? '')),
    );
    const listed = fs.readdirSync(inRoot('web/src/docs/pages')).length;
    check('every page is in the list at the side', (await visitor.locator('.side a').count()) === listed);
  }),
];
