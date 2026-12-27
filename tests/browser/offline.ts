import { part, WIDE, query, shots, site, soon } from './visitor.ts';

declare global {
  /** Whether the browser's own question was asked for. */
  var prompted: boolean | undefined;
}
/** As much of the manifest as is looked at. */
interface Manifest {
  start_url: string;
  scope: string;
  file_handlers: { action: string }[];
  icons: { src: string }[];
}

export const offline = [
  part('app', WIDE, async (p, ok, c) => {
    await p.goto(site + '/play/?live=0');
    await p.waitForSelector('html.ready #go');
    const cdp = await c.newCDPSession(p);
    const { errors, url } = await cdp.send('Page.getAppManifest');
    const m = await p.evaluate(async (u) => {
      const { isString: isText, listOf, recordOf } = await import('/raw/src/shared/guards.ts');
      const isManifest = recordOf<Manifest>(
        {
          start_url: isText,
          scope: isText,
          file_handlers: listOf(recordOf<{ action: string }>({ action: isText }, {})),
          icons: listOf(recordOf<{ src: string }>({ src: isText }, {})),
        },
        {},
      );
      const d: unknown = await (await fetch(u)).json();
      if (!isManifest(d) || !d.file_handlers[0]) throw new Error('the manifest is not what was expected');
      const at = (x: string) => new URL(x, u).href;
      const icons = await Promise.all(d.icons.map((i) => fetch(at(i.src)).then((r) => r.ok)));
      return {
        start: at(d.start_url),
        scope: at(d.scope),
        file: at(d.file_handlers[0].action),
        icons: icons.every(Boolean),
      };
    }, url);
    ok(
      'the manifest is right',
      !errors.length && m.icons && m.scope === site + '/' && m.start === site + '/play/' && m.file === m.start,
    );
    const { installabilityErrors: no } = await cdp.send('Page.getInstallabilityErrors');
    const other = no.filter((e) => e.errorId !== 'in-incognito'); // every page of this check is a private one
    ok('Chrome would install it' + (other.length ? ': ' + other.map((e) => e.errorId).join(' ') : ''), !other.length);
    await p.click('.top .menu');
    ok(
      'the settings are silent about it until the browser is ready',
      !(await p.locator('#drawer .install button').count()),
    );
    await p.evaluate(() =>
      dispatchEvent(
        Object.assign(new Event('beforeinstallprompt'), {
          prompt() {
            globalThis.prompted = true;
          },
          userChoice: new Promise(() => {}),
        }),
      ),
    );
    await p.shot('install');
    await p.click('#drawer .install button');
    ok('then Install asks its question', await p.evaluate(() => globalThis.prompted === true));
    await p.evaluate(() => dispatchEvent(new Event('appinstalled')));
    ok('and they say when it is done', /is installed/.test(await p.says('#drawer .install')));
    await p.shot('installed');
  }),
  part('offline', WIDE, async (p, ok, c) => {
    await p.goto(site + '/play/zuma/');
    await p.playing();
    await p.evaluate(() => caches.open('another-site')); // others may live at the same origin
    const kept = async () => {
      for (let i = 0; i < 60; i++) {
        if (
          await p.evaluate(
            async () =>
              !!navigator.serviceWorker.controller &&
              (await caches.keys()).filter((k) => k.startsWith('jasm-')).length === 1,
          )
        )
          return true;
        await p.waitForTimeout(250);
      }
      return false;
    };
    ok('the first visit keeps the player', await kept());
    const names = await p.evaluate(async () => {
      const all = await caches.keys();
      const own = all.find((k) => k.startsWith('jasm-'));
      if (own === undefined) throw new Error('the player is not kept');
      return { all, files: (await (await caches.open(own)).keys()).map((q) => q.url) };
    });
    ok(
      'the emulator with it',
      names.files.some((u) => /jasm\.[\w-]+\.wasm$/.test(u)),
    );
    ok('and leaves what other sites keep', names.all.includes('another-site'));
    await p.goto('about:blank');
    await c.setOffline(true);
    p.gone = true;
    const asked = p.archive;
    await p.goto(site + '/play/zuma/');
    ok('without a connection the game plays', await p.playing());
    await p.left();
    await p.waitForTimeout(800);
    ok('and the library is there', await soon(async () => (await p.isVisible('#go')) && p.archive === asked));
    await p.goto('about:blank');
    await p.goto(site + '/');
    await p.waitForSelector('html.ready #go');
    ok('the landing page’s address opens the library then', query(p) === '/play/');
    const first = await c.newPage();
    await first.goto(site + '/play/?live=0');
    await first.waitForSelector('html.ready #go'); // as an app that was just opened
    ok(
      'which begins with the games that are here',
      (await first.textContent('#name'))?.trim() === 'Zuma' &&
        /Downloaded/.test((await first.textContent('.top nav')) ?? ''),
    );
    if (shots) await first.screenshot({ path: shots + '/offline-library.png' });
    await first.close();
    await p.goto('about:blank');
    await p.goto(site + '/play/metal-slug/');
    ok(
      'a game that is not here says so',
      await p.until(() => /No connection/.test(el('#wait-say').textContent + el('#sub').textContent)),
    );
  }),
];
