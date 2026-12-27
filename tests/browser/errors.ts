import type { Route } from 'playwright-core';
import { part, WAIT, WIDE, copy, route, site, slow } from './visitor.ts';
import type { Visitor } from './visitor.ts';

/** The worker of a player: how large the file is it was given, and whether it was ended. */
interface Watched {
  jar?: number;
  gone?: boolean;
}
declare global {
  var players: Watched[];
}

export const faults = [
  // What happens when somebody does not wait: a game is left, or another opened, while it is still on its way.
  part('in a hurry', WIDE, async (p, ok, c) => {
    // Every player there is, with the file it was given, until its worker is ended.
    await c.addInitScript(() => {
      globalThis.players = [];
      const W = Worker;
      globalThis.Worker = class extends W {
        is: Watched | undefined;
        constructor(...a: ConstructorParameters<typeof Worker>) {
          super(...a);
          if (/\/player-worker/.test(String(a[0]))) {
            this.is = {};
            players.push(this.is);
          }
        }
        override postMessage(m: unknown, a?: Transferable[] | StructuredSerializeOptions) {
          const opens = typeof m === 'object' && m && 'type' in m && m.type === 'open' && 'jar' in m;
          if (this.is && opens && m.jar instanceof ArrayBuffer) this.is.jar = m.jar.byteLength;
          if (Array.isArray(a)) super.postMessage(m, a);
          else super.postMessage(m, a);
        }
        override terminate() {
          if (this.is) this.is.gone = true;
          super.terminate();
        }
      };
    });
    const hold = () => {
      const { promise, resolve: go } = Promise.withResolvers<void>();
      p.held = promise;
      return () => {
        p.held = null;
        go();
      };
    };
    const alive = () => p.evaluate(() => players.filter((x) => !x.gone && x.jar).length);
    const out = () => p.until(() => el('#play').hidden);
    const find = async (name: string) => {
      await p.keyboard.type(name);
      await p.waitForTimeout(300);
      await p.keyboard.press('Enter');
      await p.waitForTimeout(600);
    };
    // The file comes at the very moment the game is left, which takes the screen half a second.
    p.other = 'bounce-tales'; // this one has another file than the rest
    let go = hold();
    await p.goto(site + '/play/zuma/?live=0');
    await p.waitForSelector('#play.shown');
    await p.waitForTimeout(700);
    await p.leave();
    go();
    await out();
    await p.waitForTimeout(1500);
    ok(
      `a game that is left before it starts does not start any more (${await alive()} running)`,
      (await alive()) === 0,
    );
    // One is left on its way, another is played, and the first one's file comes in the end.
    await find('bounce tales');
    go = hold();
    await p.click('#go');
    await p.waitForSelector('#play.shown');
    await p.waitForTimeout(300);
    await p.leave();
    await out();
    await p.waitForTimeout(600);
    p.held = null;
    await find('zuma');
    await p.click('#go');
    ok('another game plays meanwhile', await p.playing());
    go();
    await p.waitForTimeout(1500);
    await p.keyboard.press('Escape');
    await p.click('#panel >> text=Game');
    await p.click('[data-f=over]');
    await p.yes();
    await p.waitForTimeout(1500);
    ok(
      'starting over runs its own file, not the one that came late',
      (await p.evaluate(() =>
        players
          .filter((x) => !x.gone && x.jar)
          .map((x) => x.jar)
          .join(),
      )) === String(route.length),
    );
    // Twice in a row: the first start gives way.
    await p.evaluate(() => {
      const b = els('#panel [data-f^=maker]');
      b[1]?.click();
      b[2]?.click();
      b[0]?.click();
    });
    await p.waitForTimeout(2500);
    ok(`settings changed quickly leave one game running (${await alive()})`, (await alive()) === 1);
  }),
  // What the visitor reads when the Archive is down or sends something else: what happened, and never that the game stopped. The way out stays open.
  part('archive down', { ...WIDE, serviceWorkers: 'block' }, async (p, ok) => {
    const page = '<!doctype html><title>Internet Archive</title><h1>Temporarily offline</h1>';
    const says = (re: string) =>
      p
        .waitForFunction(
          (re) => el('#wait').dataset.state === 'failed' && new RegExp(re).test(el('#wait').innerText),
          re,
        )
        .then(
          () => true,
          () => false,
        );
    for (const [what, sick, re] of [
      ['it answers 503', { status: 503, body: page }, 'Archive is not available'],
      ['too many ask it', { status: 429, body: '' }, 'Archive is not available'],
      ['it sends a page in place of the game', { status: 200, body: page }, 'Archive is not available'],
      ['it sends nothing', { status: 200, body: '' }, 'Archive is not available'],
      ['it has the file no more', { status: 404, body: page }, 'does not give out the file of Zuma'],
      ['it sends another file', { status: 200, body: copy }, 'not the right file'],
      ['it sends half of it', { status: 200, body: route.subarray(0, 30000) }, 'not the right file'],
    ] satisfies [string, Visitor['sick'], string][]) {
      p.sick = sick;
      await p.goto(site + '/play/zuma/?live=0');
      ok(`${what}: that is what is said`, (await says(re)) && !/stopped|undefined/.test(await p.innerText('#wait')));
    }
    p.sick = null;
    await p.click('.wait-act button');
    ok('Try again fetches it once it is back', await p.playing());
    p.gone = false;
    p.held = new Promise(() => {});
    await p.goto(site + '/play/bounce-tales/?live=0');
    await p.waitForSelector('#play.shown');
    await p.waitForTimeout(600);
    await p.leave();
    ok('a game that never comes can be left', await p.until(() => el('#play').hidden));
    await p.goto(site);
    await p.locator('#play').scrollIntoViewIfNeeded();
    ok(
      'the landing page shows a game that is here when the Archive is silent',
      await p
        .waitForFunction(
          () => el('#play').dataset.state === 'playing' && /Red Route|Zuma/.test(el('#play').innerText),
          null,
          { timeout: WAIT + 10000 },
        )
        .then(
          () => true,
          () => false,
        ),
    );
  }),
  // The letters come late on a slow connection. What is drawn round them has to wait, and is there in the end.
  part('late letters', { ...WIDE, serviceWorkers: 'block' }, async (p, ok, c) => {
    await c.route(/\.woff2$/, async (r) => {
      await new Promise((go) => setTimeout(go, 1500));
      await r.continue().catch(() => {});
    });
    await p.goto(site);
    ok(
      'the streaks at the headline are drawn once its letters are there',
      await p.until(() => {
        const s = el('.streaks', HTMLCanvasElement);
        return s.width && s.getContext('2d')?.getImageData(0, 0, s.width, s.height).data.some(Boolean);
      }),
    );
  }),
  // A part of the site itself does not come, or a network that wants a sign-in answers with its own page.
  part('site down', { ...WIDE, serviceWorkers: 'block' }, async (p, ok, c) => {
    p.mayMiss = p.mayFail = true;
    const page = (r: Route) => r.fulfill({ contentType: 'text/html', body: '<h1>Sign in to this network</h1>' });
    const gone = (r: Route) => r.abort('connectionfailed');
    const index = /catalog\/\w+\/index\.json$/;
    const wasm = /jasm\.[\w-]+\.wasm$/;
    const names = /catalog\/\w+\/names\.json$/;
    for (const [what, how] of [
      ['does not come', gone],
      ['is another page', page],
      ['has another shape', (r) => r.fulfill({ json: { first: 1 } })],
    ] satisfies [string, (r: Route) => Promise<void>][]) {
      await c.route(index, how);
      await p.goto(site + '/play/zuma/?live=0');
      ok(`the list ${what}: the library says so`, await p.until(() => /did not load/.test(el('#sub').textContent)));
      await c.unroute(index);
    }
    await p.click('#sub button');
    ok('and loads again', await p.playing());
    await c.route(names, page);
    await p.goto(site + '/play/?live=0');
    await p.waitForSelector('html.ready', { state: 'attached' });
    await p.keyboard.type('zuma');
    ok(
      'the search says it when the names do not come',
      await p.until(() => {
        const e = document.querySelector('#none');
        return e instanceof HTMLElement && /could not be loaded/.test(e.innerText);
      }),
    );
    await c.unroute(names);
    await c.route(wasm, gone);
    await p.goto(site + '/play/zuma/?live=0');
    ok(
      'without the emulator that is what is said',
      await p.until(() => /emulator did not load/.test(el('#wait').innerText)),
    );
    await c.unroute(wasm);
    await p.click('.wait-act button');
    ok('and loading again plays the game', await p.playing());
  }),
  // The browser keeps nothing, or has no room left: games play, and the visitor is told once.
  part('keeps nothing', { ...WIDE, serviceWorkers: 'block' }, async (p, ok) => {
    p.mayFail = true;
    const note = (re: string) =>
      p
        .waitForFunction(
          (re) => new RegExp(re).test(el('.sill-mark').textContent) && !/undefined/.test(el('.sill-mark').textContent),
          re,
        )
        .then(
          () => true,
          () => false,
        );
    const left = () => p.until(() => el('#play').hidden);
    await p.addInitScript(() => {
      const how = new URLSearchParams(location.search).get('how');
      if (how === 'shut')
        for (const k of ['localStorage', 'sessionStorage', 'indexedDB'])
          Object.defineProperty(globalThis, k, {
            get() {
              throw new DOMException('Access is denied for this document.', 'SecurityError');
            },
          });
      if (how === 'full')
        IDBObjectStore.prototype.put = () => {
          throw new DOMException('Quota exceeded', 'QuotaExceededError');
        };
      if (how === 'never') Object.assign(IDBFactory.prototype, { open: () => ({}) });
      if (how === 'mute')
        Object.assign(globalThis, {
          AudioContext: class {
            constructor() {
              throw new DOMException('no more of them', 'NotSupportedError');
            }
          },
        });
    });
    for (const [how, what, re] of [
      ['shut', 'storage is refused', 'no access to its storage'],
      ['never', 'its database never opens', 'no access to its storage'],
      ['full', 'the disk is full', 'no room left'],
      ['mute', 'there is no sound to be had', ''],
    ]) {
      await p.goto(`${site}/play/zuma/?live=0&how=${how}`);
      ok(`${what}: the game plays`, await p.playing());
      if (re) ok('and it is said', await note(re));
      await p.leave();
      ok('it can be left', await left());
    }
    // A place left off that cannot be read is no reason not to play. One that can be read has to be taken up.
    await p.goto(site + '/play/zuma/?live=0');
    await p.playing();
    await p.waitForTimeout(1200);
    await p.leave();
    await left();
    await p.goto(site + '/play/zuma/?live=0');
    ok('a whole moment is gone on with', await note('Back where you left off'));
    await p.leave();
    await left();
    await p.evaluate(async () => {
      const store = await import('/raw/src/emulator/storage/database.ts');
      const { isRecord } = await import('/raw/src/shared/guards.ts');
      for (const [k, was] of await store.getByPrefix('states', '', isRecord))
        await store.put('states', k, { ...was, data: new Blob([new Uint8Array(3000)]) });
    });
    await p.goto(site + '/play/zuma/?live=0');
    ok('a damaged one is said, and the game begins anew', (await note('could not be read')) && (await p.playing()));
  }),
  // The emulator fails or never comes back, as damaged files make it do. The worker is told to do so here, whatever the emulator can stand by then.
  part('stuck', { ...WIDE, serviceWorkers: 'block' }, async (p, ok, c) => {
    p.mayFail = true;
    await c.route(/\/player-worker-[\w-]+\.js$/, async (r) => {
      const a = await r.fetch();
      await r.fulfill({
        response: a,
        body:
          (await a.text()) +
          `\n{ const now = performance.now.bind(performance); let fail; performance.now = () => { if (fail === 53) throw new WebAssembly.RuntimeError('unreachable'); if (fail === 55) for (;;); return now(); }; addEventListener('message', ({ data }) => { if (data.type === 'key' && data.down) fail = data.code; }); }`,
      });
    });
    const says = (re: string) =>
      p
        .waitForFunction(
          (re) => el('#wait').dataset.state === 'failed' && new RegExp(re).test(el('#wait').innerText),
          re,
          { timeout: WAIT + 15000 },
        )
        .then(
          () => true,
          () => false,
        );
    const out = () => p.until(() => el('#play').hidden);
    await p.goto(site + '/play/zuma/?live=0');
    await p.playing();
    await p.keyboard.press('5');
    ok('when the emulator fails it is said', await says('emulator failed'));
    await p.click('.wait-act button');
    ok('and the game can be started again', await p.playing());
    await p.keyboard.press('7');
    await p.waitForTimeout(3500);
    const t = Date.now();
    await p.leave();
    await out();
    ok(`a game that hangs can be left (${Date.now() - t} ms)`, Date.now() - t < (slow ? 15000 : 5000));
    await p.click('#go');
    await p.playing();
    await p.keyboard.press('7');
    ok('and left alone, it is said that it stopped answering', await says('stopped answering'));
    await p.click('.wait-act button >> nth=1');
    ok('which can be left too', await out());
  }),
];
