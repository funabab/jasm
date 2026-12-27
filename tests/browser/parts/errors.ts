import type { Route } from 'playwright-core';
import { WIDE } from '../browsers.ts';
import { isSmallComputer, PATIENCE_MS } from '../options.ts';
import { part } from '../runner.ts';
import type { Visitor } from '../visitor.ts';

const WITHOUT_SERVICE_WORKER = { ...WIDE, serviceWorkers: 'block' } as const;
const STUCK_PATIENCE_MS = PATIENCE_MS + 15_000;
const LONGEST_WAY_OUT_MS = isSmallComputer ? 15_000 : 5000;
const TIME_TO_GET_STUCK_MS = 3500;

const failsWith = (visitor: Visitor, words: string, timeout = PATIENCE_MS) =>
  visitor.until(
    (words) => el('#wait').dataset.state === 'failed' && el('#wait').innerText.includes(words),
    words,
    timeout,
  );
const markSays = (visitor: Visitor, words: string) =>
  visitor.until((words) => el('.sill-mark').textContent.includes(words), words);
const tryAgain = (visitor: Visitor) => visitor.click('.wait-act button');

const breakStorageOrSound = () => {
  const fault = new URLSearchParams(location.search).get('fault');
  if (fault === 'no storage')
    for (const name of ['localStorage', 'sessionStorage', 'indexedDB'])
      Object.defineProperty(globalThis, name, {
        get() {
          throw new DOMException('Access is denied for this document.', 'SecurityError');
        },
      });
  if (fault === 'silent database') Object.assign(IDBFactory.prototype, { open: () => ({}) });
  if (fault === 'full disk')
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    };
  if (fault === 'no sound')
    Object.assign(globalThis, {
      AudioContext: class {
        constructor() {
          throw new DOMException('no more of them', 'NotSupportedError');
        }
      },
    });
};

const FAILS_AT_KEY_5_AND_HANGS_AT_KEY_7 = `
{
  const realNow = performance.now.bind(performance);
  let pressed;
  performance.now = () => {
    if (pressed === 53) throw new WebAssembly.RuntimeError('unreachable');
    if (pressed === 55) for (;;);
    return realNow();
  };
  addEventListener('message', ({ data }) => { if (data.type === 'key' && data.down) pressed = data.code; });
}`;

export const errorParts = [
  part('archive down', WITHOUT_SERVICE_WORKER, async (visitor, check) => {
    const { archive } = visitor;
    const body = '<!doctype html><title>Internet Archive</title><h1>Temporarily offline</h1>';
    archive.answer = { status: 404, body };
    await visitor.visit('/play/zuma/?live=0');
    check(
      'a game the Archive has no more: that is what is said',
      await failsWith(visitor, 'does not give out the file of Zuma'),
    );
    archive.answer = { status: 503, body };
    await visitor.reload();
    check('the Archive is down: that is what is said', await failsWith(visitor, 'Archive is not available'));
    archive.answer = null;
    await tryAgain(visitor);
    check('Try again fetches the game once the Archive is back', await visitor.gameStarts());

    archive.holdAnswers();
    await visitor.visit('/play/bounce-tales/?live=0');
    await visitor.waitForSelector('#play.shown');
    check('a game that never comes can be left', await visitor.leaveGame());
    await visitor.visit('');
    await visitor.locator('#play').scrollIntoViewIfNeeded();
    check(
      'the landing page shows a game that is here when the Archive does not answer',
      await visitor.until(
        () => el('#play').dataset.state === 'playing' && /Red Route|Zuma/.test(el('#play').innerText),
        null,
        PATIENCE_MS + 10_000,
      ),
    );
  }),

  part('site down', WITHOUT_SERVICE_WORKER, async (visitor, check, context) => {
    visitor.mayMissFiles = visitor.mayThrow = true;
    const signInPage = (route: Route) =>
      route.fulfill({ contentType: 'text/html', body: '<h1>Sign in to this network</h1>' });
    const noConnection = (route: Route) => route.abort('connectionfailed');
    const LIST = /catalog\/\w+\/index\.json$/;
    const NAMES = /catalog\/\w+\/names\.json$/;
    const EMULATOR = /jasm\.[\w-]+\.wasm$/;

    await context.route(LIST, signInPage);
    await visitor.visit('/play/zuma/?live=0');
    check(
      'the library says when its list does not load',
      await visitor.until(() => /did not load/.test(el('#sub').textContent)),
    );
    await context.unroute(LIST);
    await visitor.click('#sub button');
    check('and loads again', await visitor.gameStarts());

    await context.route(NAMES, signInPage);
    await context.route(EMULATOR, noConnection);
    await visitor.openLibrary();
    await visitor.keyboard.type('zuma');
    check(
      'the search says when the names do not load',
      await visitor.until(() =>
        /could not be loaded/.test(document.querySelector<HTMLElement>('#none')?.innerText ?? ''),
      ),
    );
    await visitor.keyboard.press('Escape');
    await visitor.click('#go');
    check(
      'a game says when the emulator does not load',
      await visitor.until(() => /emulator did not load/.test(el('#wait').innerText)),
    );
    await context.unroute(EMULATOR);
    await tryAgain(visitor);
    check('and plays once it does', await visitor.gameStarts());
  }),

  part('keeps nothing', WITHOUT_SERVICE_WORKER, async (visitor, check) => {
    visitor.mayThrow = true;
    await visitor.addInitScript(breakStorageOrSound);
    for (const [fault, note] of [
      ['no storage', 'no access to its storage'],
      ['silent database', 'no access to its storage'],
      ['full disk', 'no room left'],
      ['no sound', null],
    ] as const) {
      await visitor.visit(`/play/zuma/?live=0&fault=${encodeURIComponent(fault)}`);
      check(`${fault}: the game plays`, await visitor.gameStarts());
      if (note) check(`${fault}: the visitor is told`, await markSays(visitor, note));
      check(`${fault}: the game can be left`, await visitor.leaveGame());
    }

    await visitor.openGame('zuma');
    await visitor.leaveGame();
    await visitor.click('#go');
    check('a game goes on where it was left', await markSays(visitor, 'Back where you left off'));
    await visitor.leaveGame();
    await visitor.evaluate(async () => {
      const store = await import('/raw/src/emulator/storage/database.ts');
      const { isRecord } = await import('/raw/src/shared/guards.ts');
      for (const [key, moment] of await store.getByPrefix('states', '', isRecord))
        await store.put('states', key, { ...moment, data: new Blob([new Uint8Array(3000)]) });
    });
    await visitor.click('#go');
    check(
      'where that place is damaged it is said, and the game begins anew',
      (await markSays(visitor, 'could not be read')) && (await visitor.gameStarts()),
    );
  }),

  part('stuck', WITHOUT_SERVICE_WORKER, async (visitor, check, context) => {
    visitor.mayThrow = true;
    await context.route(/\/player-worker-[\w-]+\.js$/, async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: (await response.text()) + FAILS_AT_KEY_5_AND_HANGS_AT_KEY_7 });
    });
    await visitor.openGame('zuma');
    await visitor.keyboard.press('5');
    check('when the emulator fails it is said', await failsWith(visitor, 'emulator failed', STUCK_PATIENCE_MS));
    await tryAgain(visitor);
    check('and the game can be started again', await visitor.gameStarts());

    await visitor.keyboard.press('7');
    await visitor.waitForTimeout(TIME_TO_GET_STUCK_MS);
    const start = Date.now();
    await visitor.leaveGame();
    const took = Date.now() - start;
    check(`a game that hangs can be left (${took} ms)`, took < LONGEST_WAY_OUT_MS);
    await visitor.click('#go');
    await visitor.gameStarts();
    await visitor.keyboard.press('7');
    check(
      'if nobody leaves it, it is said that it stopped answering',
      await failsWith(visitor, 'stopped answering', STUCK_PATIENCE_MS),
    );
    await visitor.click('.wait-act button >> nth=1');
    check('and it can still be left', await visitor.gameIsGone());
  }),
];
