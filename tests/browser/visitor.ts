import type { BrowserContext, Page } from 'playwright-core';
import { eventually as waitUntil } from '../lib/eventually.ts';
import { FakeArchive } from './fake-archive.ts';
import { PATIENCE_MS, shotsFolder, site, sitePath } from './options.ts';
import { installPageHelpers, unplugRealControllers } from './page-helpers.ts';

interface ToleratedFaults {
  mayThrow: boolean;
  mayMissFiles: boolean;
  mayBreakPolicy: boolean;
}

const SCREEN_SIZE_PATIENCE_MS = PATIENCE_MS + 5000;
const ANIMATIONS_MS = 500;

export const eventually = (condition: () => Promise<unknown>, timeoutMs: number = PATIENCE_MS): Promise<boolean> =>
  waitUntil(condition, timeoutMs);

const actionsOf = (page: Page, partName: string) => {
  type PageFunction<A> = Parameters<typeof page.evaluate<unknown, A>>[0];
  function until(condition: () => unknown): Promise<boolean>;
  function until<A>(condition: PageFunction<A>, argument: A, timeoutMs?: number): Promise<boolean>;
  function until<A>(...args: [() => unknown] | [PageFunction<A>, A, number?]): Promise<boolean> {
    const isTrue =
      args.length === 1
        ? eventually(() => page.evaluate(args[0]))
        : eventually(() => page.evaluate<unknown, A>(args[0], args[1]), args[2]);
    return isTrue.catch(() => false);
  }

  const visit = (address: string) => page.goto(site + address);
  const textOf = async (selector: string) => ((await page.textContent(selector)) ?? '').trim();
  const gameStarts = () => until(() => document.querySelector('#play.shown #wait.gone'));
  const settingsAreOpen = () => page.evaluate(() => !el('#panel').hidden);
  const gameIsGone = () => until(() => el('#play').hidden);

  async function openLibraryAt(endOfAddress: string): Promise<void> {
    await visit(`/play/${endOfAddress}`);
    await page.waitForSelector('html.ready #go');
  }

  async function clickInBar(selector: string): Promise<void> {
    for (let attempt = 0; attempt < 20; attempt++) {
      await page.mouse.move(700, 20 + (attempt % 2));
      const keepsBarOpen = await page.evaluate((selector) => {
        const button = el(selector);
        button.focus({ focusVisible: false });
        return document.activeElement === button;
      }, selector);
      if (keepsBarOpen) break;
    }
    await page.click(selector);
  }

  return {
    until,
    visit,
    textOf,
    gameStarts,
    gameIsGone,
    settingsAreOpen,
    clickInBar,
    async startsAgainAfter(action: () => Promise<unknown>): Promise<boolean> {
      await page.evaluate(() => {
        const cover = el('#wait');
        delete cover.dataset.hasCome;
        new MutationObserver((_changes, observer) => {
          if (cover.classList.contains('gone')) return;
          cover.dataset.hasCome = 'yes';
          observer.disconnect();
        }).observe(cover, { attributeFilter: ['class'] });
      });
      await action();
      return (await until(() => el('#wait').dataset.hasCome && el('#panel').hidden)) && gameStarts();
    },
    path(): string {
      const url = new URL(page.url());
      return url.pathname.slice(sitePath.length) + url.search;
    },
    openLibrary: ({ hasLivePreviews = false } = {}) => openLibraryAt(hasLivePreviews ? '' : '?live=0'),
    openLibraryAt,
    async openGame(slug: string): Promise<boolean> {
      await visit(`/play/${slug}/?live=0`);
      return gameStarts();
    },
    async leaveGame(): Promise<boolean> {
      await clickInBar('#leave');
      return gameIsGone();
    },
    async openSettings(tab?: 'Game' | 'Saves' | 'Controls' | 'Picture' | 'Sound'): Promise<void> {
      if (!(await settingsAreOpen())) await clickInBar('#tune');
      if (tab) await page.click(`#panel [data-f=tab${tab}]`);
    },
    async findGame(typed: string, title: RegExp): Promise<boolean> {
      await page.keyboard.press('/');
      await page.fill('#q', typed);
      const isFound = await until(
        (title) => new RegExp(title, 'i').test(document.querySelector('#hits li')?.textContent ?? ''),
        title.source,
      );
      await page.keyboard.press('Enter');
      await page.waitForSelector('#find', { state: 'hidden' });
      return isFound && until((title) => new RegExp(title, 'i').test(el('#name').textContent.trim()), title.source);
    },
    addFile: (file: Parameters<Page['setInputFiles']>[1]) => page.setInputFiles('#files', file),
    async confirm(): Promise<string> {
      await page.waitForSelector('#ask[open]');
      const question = await textOf('#ask h2');
      await page.click('#ask button:last-of-type');
      await page.waitForFunction(
        (question) =>
          !el('#ask', HTMLDialogElement).open ||
          document.querySelector('#ask h2')?.textContent.trim() !== question ||
          document.querySelector('#ask .fit') !== null,
        question,
      );
      return question;
    },
    async confirmScreenSize(): Promise<string> {
      await page.waitForSelector('#ask .fit-size', { timeout: SCREEN_SIZE_PATIENCE_MS });
      const sizes = await textOf('#ask .fit');
      await page.click('#ask .key.lit');
      await page.waitForSelector('#ask', { state: 'hidden' });
      return sizes;
    },
    ownFileIsChosen: () =>
      until(() => {
        const place: unknown = JSON.parse(sessionStorage.getItem('jasm.at') ?? '{}');
        const isPlace = typeof place === 'object' && place !== null && 'id' in place;
        return document.querySelector('.board') && isPlace && String(place.id).startsWith('mine');
      }),
    chosenResultIsInSight: () =>
      page.evaluate(() => {
        const chosen = el('#hits [aria-selected=true]').getBoundingClientRect();
        const heading = el('.find header').getBoundingClientRect();
        return chosen.top >= heading.bottom - 0.5 && chosen.bottom <= innerHeight + 0.5;
      }),
    async saveShot(name: string): Promise<void> {
      if (!shotsFolder) return;
      await page.waitForTimeout(ANIMATIONS_MS);
      await page.screenshot({ path: `${shotsFolder}/${partName}-${name}.png` });
    },
  };
};

export type Visitor = Page &
  ToleratedFaults & { archive: FakeArchive; foreignRequests: string[]; pageFaults: string[] } & ReturnType<
    typeof actionsOf
  >;

export async function createVisitor(context: BrowserContext, partName: string): Promise<Visitor> {
  const page = await context.newPage();
  context.setDefaultTimeout(PATIENCE_MS);
  await context.addInitScript(installPageHelpers);
  await context.addInitScript(unplugRealControllers);
  const archive = new FakeArchive();
  const visitor: Visitor = Object.assign(page, actionsOf(page, partName), {
    archive,
    foreignRequests: [],
    pageFaults: [],
    mayThrow: false,
    mayMissFiles: false,
    mayBreakPolicy: false,
  });
  collectPageFaults(visitor);
  await context.route(
    (url) => url.protocol.startsWith('http') && url.origin !== new URL(site).origin && url.hostname !== 'archive.org',
    (route) => {
      visitor.foreignRequests.push(route.request().url());
      return route.abort();
    },
  );
  await archive.standIn(context);
  return visitor;
}

function collectPageFaults(visitor: Visitor): void {
  visitor.on('pageerror', (error) => {
    const place = /[\w.-]+\.js:\d+:\d+/.exec(error.stack ?? '')?.[0] ?? '';
    if (!visitor.mayThrow) visitor.pageFaults.push(`${error.message} ${place}`);
  });
  visitor.on('response', (response) => {
    const isMissing = response.status() >= 400 && response.url().startsWith(site);
    if (isMissing && !visitor.mayMissFiles) visitor.pageFaults.push(`${response.status()} ${response.url()}`);
  });
  visitor.on('console', (message) => {
    const breaksPolicy = message.text().includes('Content Security Policy');
    if (breaksPolicy && !visitor.mayBreakPolicy) visitor.pageFaults.push(message.text());
  });
}
