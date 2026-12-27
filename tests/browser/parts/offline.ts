import { WIDE } from '../browsers.ts';
import { shotsFolder, site } from '../options.ts';
import { part } from '../runner.ts';
import type { Visitor } from '../visitor.ts';

interface Manifest {
  start_url: string;
  scope: string;
  file_handlers: { action: string }[];
  icons: { src: string }[];
}

const readManifest = (visitor: Visitor, url: string) =>
  visitor.evaluate(async (url) => {
    const { isString, listOf, recordOf } = await import('/raw/src/shared/guards.ts');
    const isManifest = recordOf<Manifest>(
      {
        start_url: isString,
        scope: isString,
        file_handlers: listOf(recordOf<{ action: string }>({ action: isString }, {})),
        icons: listOf(recordOf<{ src: string }>({ src: isString }, {})),
      },
      {},
    );
    const manifest: unknown = await (await fetch(url)).json();
    if (!isManifest(manifest)) throw new Error('the manifest is not what was expected');
    const absolute = (address: string) => new URL(address, url).href;
    const icons = await Promise.all(manifest.icons.map(({ src }) => fetch(absolute(src))));
    return {
      start: absolute(manifest.start_url),
      scope: absolute(manifest.scope),
      opensFilesAt: manifest.file_handlers.map(({ action }) => absolute(action)),
      hasItsIcons: icons.length > 0 && icons.every((icon) => icon.ok),
    };
  }, url);

export const offlineParts = [
  part('app', WIDE, async (visitor, check, context) => {
    await visitor.openLibrary();
    const devTools = await context.newCDPSession(visitor);
    const { errors, url } = await devTools.send('Page.getAppManifest');
    const manifest = await readManifest(visitor, url);
    const player = `${site}/play/`;
    check(
      'the manifest names the player, the icons are there, and files open in it',
      !errors.length &&
        manifest.hasItsIcons &&
        manifest.scope === `${site}/` &&
        manifest.start === player &&
        manifest.opensFilesAt.join() === player,
    );
    const { installabilityErrors } = await devTools.send('Page.getInstallabilityErrors');
    const errorIds = installabilityErrors.map(({ errorId }) => errorId).filter((id) => id !== 'in-incognito');
    check(['Chrome would install it', ...errorIds].join(' '), !errorIds.length);

    await visitor.click('.top .menu');
    check(
      'the settings do not offer it before the browser is ready',
      !(await visitor.locator('#drawer .install button').count()),
    );
    const questionAsked = visitor.evaluate(
      () =>
        new Promise<boolean>((resolve) => {
          const prompt = () => resolve(true);
          const event = new Event('beforeinstallprompt');
          dispatchEvent(Object.assign(event, { prompt, userChoice: new Promise(() => {}) }));
        }),
    );
    await visitor.saveShot('install');
    await visitor.click('#drawer .install button');
    check("then Install asks the browser's question", await questionAsked);
    await visitor.evaluate(() => dispatchEvent(new Event('appinstalled')));
    check(
      'and they say when it is done',
      await visitor.until(() => /is installed/.test(el('#drawer .install').textContent)),
    );
    await visitor.saveShot('installed');
  }),

  part('offline', WIDE, async (visitor, check, context) => {
    const { archive } = visitor;
    await visitor.visit('/play/zuma/');
    await visitor.gameStarts();
    await visitor.evaluate(() => caches.open('another-site'));
    check(
      'the first visit keeps the player, with the emulator',
      await visitor.until(async () => {
        const own = (await caches.keys()).filter((name) => name.startsWith('jasm-'));
        if (!navigator.serviceWorker.controller || own.length !== 1 || !own[0]) return false;
        const files = (await (await caches.open(own[0])).keys()).map(({ url }) => url);
        return files.some((url) => /jasm\.[\w-]+\.wasm$/.test(url));
      }),
    );
    check(
      'and leaves alone what another site at this address keeps',
      await visitor.evaluate(() => caches.has('another-site')),
    );

    await visitor.goto('about:blank');
    await context.setOffline(true);
    archive.isOffline = true;
    archive.requestedFiles = [];
    await visitor.visit('/play/zuma/');
    check('without a connection the game plays', await visitor.gameStarts());
    await visitor.leaveGame();
    check('and the library is there', (await visitor.isVisible('#go')) && !archive.requestedFiles.length);
    await visitor.goto('about:blank');
    await visitor.visit('/');
    await visitor.waitForSelector('html.ready #go');
    check('the address of the landing page opens the library then', visitor.path() === '/play/');

    const newWindow = await context.newPage();
    await newWindow.goto(`${site}/play/?live=0`);
    await newWindow.waitForSelector('html.ready #go');
    check(
      'which begins with the games that are here',
      (await newWindow.textContent('#name'))?.trim() === 'Zuma' &&
        /Downloaded/.test((await newWindow.textContent('.top nav')) ?? ''),
    );
    if (shotsFolder) await newWindow.screenshot({ path: `${shotsFolder}/offline-library.png` });
    await newWindow.close();
    await visitor.visit('/play/metal-slug/');
    check(
      'a game that is not here says so',
      await visitor.until(() => /No connection/.test(el('#wait-say').textContent + el('#sub').textContent)),
    );
  }),
];
