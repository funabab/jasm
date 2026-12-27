import { must } from '../../../tools/lib/args.ts';
import { WIDE } from '../browsers.ts';
import { watchGameWorkers } from '../game-workers.ts';
import { sitePath } from '../options.ts';
import { part } from '../runner.ts';
import { tamperedRedRoute } from '../test-files.ts';
import { readListInPage } from './game-list.ts';

declare global {
  var foreignScriptRan: boolean | undefined;
}
interface ListedGame {
  title: string;
  maker?: string;
  adult?: boolean;
}

const TIME_FOR_A_PREVIEW_MS = 1500;

export const addressParts = [
  part('pages', WIDE, async (visitor, check, context) => {
    await watchGameWorkers(context);
    await visitor.visit('/play/zuma/');
    const title = await visitor.title();
    check(
      'the address of a game starts the game, and the title stays its own',
      (await visitor.gameStarts()) && /^Zuma · /.test(title) && (await visitor.title()) === title,
    );
    check(
      'it starts at its beginning',
      (await visitor.evaluate(() => gameWorkers.at(-1)?.startsFrom)) === 'its beginning',
    );
    await visitor.leaveGame();
    check(
      'the library has its own title again',
      (await visitor.until(() => /Play J2ME games/.test(document.title))) && visitor.path() === '/play/',
    );
    await visitor.click('#go');
    await visitor.gameStarts();
    check('a game opened there gets the title of its page', (await visitor.title()) === title);

    const { pagesRead, wrongPages } = await visitor.evaluate(async (sitePath) => {
      const { isBoolean, isRecord, isString, listOf, recordOf } = await import('/raw/src/shared/guards.ts');
      const { assignSlugs } = await import('/raw/src/emulator/games/game-addresses.ts');
      const isListedGame = recordOf<ListedGame>({ title: isString }, { maker: isString, adult: isBoolean });
      const list: unknown = await (await fetch('/raw/catalog/archive.json')).json();
      if (!isRecord(list) || !listOf(isListedGame)(list.games)) throw new Error('archive.json is no list of games');
      const games = assignSlugs(list.games);
      const hasUnusualLetters = (title: string) => !/^[\x20-\x7e]*$/.test(title);
      const sample = games.filter((game, i) => i % 457 === 0 || hasUnusualLetters(game.title)).slice(0, 60);
      const adultGames = games.filter((game) => game.adult).slice(0, 5);
      const wrongPages: string[] = [];
      for (const game of [...sample, ...adultGames]) {
        const response = await fetch(`${sitePath}/play/${encodeURIComponent(game.slug)}/`);
        const page = new DOMParser().parseFromString(await response.text(), 'text/html');
        const contentOf = (name: string) => page.querySelector(`meta[name=${name}]`)?.getAttribute('content') ?? '';
        const description = contentOf('description');
        const isRight =
          response.ok &&
          page.title.startsWith(`${game.title} · `) &&
          page.querySelector('#name')?.textContent === game.title &&
          description.includes(game.title) &&
          (game.adult
            ? description.includes('for adults') && contentOf('robots') === 'noindex'
            : description.includes(game.maker ?? ''));
        if (!isRight) wrongPages.push(game.slug);
      }
      return { pagesRead: sample.length + adultGames.length, wrongPages };
    }, sitePath);
    check([`${pagesRead} pages say what game they are`, ...wrongPages].join(' '), pagesRead > 30 && !wrongPages.length);

    visitor.mayMissFiles = true;
    await visitor.visit('/play/no-such-game-at-all/');
    await visitor.waitForURL(/\/play\/$/);
    await visitor.waitForSelector('html.ready #go');
    check('a name that is not on the list leads to the library', visitor.path() === '/play/');
  }),

  part('only the list', WIDE, async (visitor, check) => {
    const { archive } = visitor;
    for (const address of [
      '?game=https%3A%2F%2Fexample.com%2Fgame.jar',
      '?jar=https%3A%2F%2Fexample.com%2Fgame.jar',
      '#https://example.com/game.jar',
    ]) {
      await visitor.goto('about:blank');
      await visitor.openLibraryAt(address);
      check(
        `/play/${address} opens the library and no game`,
        !(await visitor.isVisible('#play.shown')) && !visitor.path().includes('game='),
      );
    }

    archive.answer = { body: tamperedRedRoute };
    await visitor.visit('/play/zuma/?live=0');
    check(
      'a file that is not the one on the list is not opened',
      await visitor.until(() => /not the right file/.test(el('#wait-say').textContent)),
    );
    check(
      'and not kept',
      await visitor.evaluate(async () => {
        const { keys } = await import('/raw/src/emulator/storage/database.ts');
        return !(await keys('jars')).some((key) => /zuma/i.test(key));
      }),
    );

    visitor.mayBreakPolicy = true;
    check(
      'the browser itself refuses to fetch or run anything from elsewhere',
      (await visitor.evaluate(async () => {
        const isRefused = (url: string) =>
          fetch(url).then(
            () => false,
            () => true,
          );
        const scriptIsRefused = (script: { src?: string; textContent?: string }) =>
          new Promise<boolean>((resolve) => {
            const element = Object.assign(document.createElement('script'), script);
            element.onerror = () => resolve(true);
            element.onload = () => resolve(false);
            document.head.append(element);
            const inlineScriptsRunAtOnce = 'textContent' in script;
            if (inlineScriptsRunAtOnce) resolve(!globalThis.foreignScriptRan);
          });
        return (
          (await isRefused('https://example.com/a.jar')) &&
          (await scriptIsRefused({ src: 'https://example.com/a.js' })) &&
          (await scriptIsRefused({ textContent: 'globalThis.foreignScriptRan = true' }))
        );
      })) && !visitor.foreignRequests.length,
    );
  }),

  part('adult', WIDE, async (visitor, check, context) => {
    const { archive } = visitor;
    await visitor.openLibrary();
    const slug = must((await readListInPage(visitor)).first[4], 'the fifth page of the list');
    archive.adultGame = slug;
    archive.requestedFiles = [];
    const address = `/play/${slug}/`;
    const gameIsShown = () => visitor.isVisible('#play.shown');

    await visitor.visit(address);
    await visitor.waitForSelector('#ask[open]');
    await visitor.saveShot('warning');
    check(
      'a link to a game for adults warns first, with Back chosen',
      /is for adults/.test(await visitor.textOf('#ask h2')) &&
        /18/.test(await visitor.textOf('#ask')) &&
        !(await gameIsShown()) &&
        (await visitor.evaluate(() => focused().textContent)) === 'Back',
    );
    await visitor.keyboard.press('Escape');
    await visitor.waitForTimeout(TIME_FOR_A_PREVIEW_MS);
    check(
      'Back leaves the visitor in the library, where the game has its mark and no preview',
      !(await gameIsShown()) &&
        visitor.path() === '/play/' &&
        /18\+/.test(await visitor.textOf('#sub')) &&
        !(await visitor.evaluate(() => document.querySelector('.board.focus.live, .board.focus .photo.on'))) &&
        archive.requestedFiles.length < 7,
    );
    await visitor.saveShot('mark');
    await visitor.click('#go');
    await visitor.confirm();
    check('whoever confirms plays it', (await visitor.gameStarts()) && visitor.path() === address);

    const startsUnasked = async () =>
      (await visitor.gameStarts()) && !(await visitor.isVisible('#ask[open]')) && visitor.path() === address;
    await visitor.reload();
    check('it does not ask again after a reload', await startsUnasked());
    await visitor.leaveGame();
    await visitor.click('#go');
    check('nor when the game is opened from the library again', await startsUnasked());

    const otherTab = await context.newPage();
    await otherTab.goto(visitor.url());
    await otherTab.waitForSelector('#ask[open]');
    check('a link to it in another tab warns again', !(await otherTab.isVisible('#play.shown')));
    await otherTab.close();
  }),
];
