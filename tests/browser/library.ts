import type { Page } from 'playwright-core';
import { isCatalogIndex } from '../../web/src/emulator/games/catalog.ts';
import type { CatalogIndex } from '../../web/src/emulator/games/catalog.ts';
import { must } from '../../tools/lib/args.ts';
import { part, WIDE, base, query, route, site, soon, sum } from './visitor.ts';

declare global {
  /** Set by a script the browser has to refuse. */
  var ran: boolean | undefined;
}
/** As much of a line of the list as the pages are held against. */
interface Told {
  title: string;
  maker?: string;
  adult?: boolean;
}

/** The start of the list, as it stands in the library's page. */
async function startOf(p: Page): Promise<CatalogIndex> {
  const v: unknown = JSON.parse(must(await p.textContent('#list'), 'the list in the page'));
  if (!isCatalogIndex(v)) throw new Error('the list in the page is not what was expected');
  return v;
}

export const library = [
  part('library', WIDE, async (p, ok) => {
    await p.goto(site + '/play/');
    ok('the game in the middle plays', await p.until(() => document.querySelector('.board.live')));
    await p.shot('shelf');
    const name = await p.textContent('#name');
    await p.click('#go');
    ok('Play takes it over', await p.playing());
    const at = query(p);
    ok(`its address is short (${at})`, /^\/play\/[a-z0-9-]+\/$/.test(at));
    await p.waitForTimeout(500);
    await p.shot('game');
    await p.keyboard.press('Escape');
    ok('Escape opens the settings', await p.isVisible('#panel'));
    await p.keyboard.press('Escape');
    await p.left();
    await p.waitForTimeout(1200);
    ok(
      'leaving puts the library back',
      query(p) === '/play/' && (await p.textContent('#name')) === name && (await p.isVisible('#go')),
    );
    await p.goForward();
    ok('the way forward opens the game again', (await p.playing()) && query(p) === at);
    await p.goBack();
    ok(
      'the way back leaves it',
      (await p.until(() => el('#play').hidden && el('#go').checkVisibility())) && query(p) === '/play/',
    );
    await p.keyboard.press('ArrowRight');
    await p.waitForTimeout(600);
    ok('an arrow moves along', await soon(async () => (await p.textContent('#name')) !== name));
    await p.keyboard.type('zuma');
    await p.waitForTimeout(300);
    await p.keyboard.press('Enter');
    await p.waitForTimeout(600);
    ok('typing searches', (await p.textContent('#name')) === 'Zuma');
    await p.click('.menu');
    ok('Settings tell what is kept', await p.until(() => /games? takes? /.test(el('#drawer').textContent)));
    await p.click('text=500 MB');
    await p.waitForTimeout(300);
    await p.shot('settings');
    ok(
      'and change the limit',
      (await p.evaluate(async () => (await import('/raw/src/emulator/games/download-cache.ts')).cacheLimitMb())) ===
        500,
    );
    await p.click('text=Remove downloaded games');
    await p.yes();
    ok('and remove them', await p.until(() => /None yet/.test(el('#drawer').textContent)));
  }),
  ...(
    [
      ['Italian', 'it-IT', '1Contro 100', /1Contro100/],
      ['English', 'en-GB', '1 vs 100', /1_vs_100/],
      ['Swedish', 'sv-SE', '1 vs 100', /1_vs_100/],
    ] as const
  ).map(([name, locale, title, file]) =>
    part(name, { ...WIDE, locale }, async (p, ok) => {
      const asked: string[] = [];
      p.on('request', (r) => {
        if (/archive\.org/.test(r.url())) asked.push(decodeURIComponent(r.url()));
      });
      await p.goto(site + '/play/1-vs-100/');
      await p.waitForSelector('html.ready', { state: 'attached' });
      ok(
        'the game comes in the language of the browser',
        (await p.until(
          (t) => el('#name').textContent === t || document.querySelector('#game-title')?.textContent === t,
          title,
        )) &&
          (await p.until(() => document.querySelector('#play.shown #wait.gone'))) &&
          asked.some((u) => file.test(u)),
      );
      ok('under one address', query(p) === '/play/1-vs-100/');
      await p.left();
      await p.waitForTimeout(800);
      await p.shot('shelf');
      const found = async (q: string) => {
        await p.keyboard.type(q);
        await p.waitForTimeout(500);
        const t = await p.evaluate(() => els('#hits li').map((e) => e.textContent));
        await p.keyboard.press('Escape');
        await p.waitForTimeout(400);
        return t;
      };
      const one = await found('1 vs 100');
      const two = await found('1contro');
      ok(
        `and is found by either name, once (${one.length}, ${two.length})`,
        one.filter((t) => t.includes(title)).length === 1 &&
          two[0]?.includes(title) &&
          two.filter((t) => t.includes(title)).length === 1,
      );
    }),
  ),
  // Without the worker that keeps pages of the list for days without a connection: here some are to be missing.
  part('list', { ...WIDE, serviceWorkers: 'block' }, async (p, ok, c) => {
    await p.goto(site + '/play/?live=0');
    await p.waitForSelector('html.ready #go');
    await p.waitForTimeout(600);
    const name = () => p.says('#name');
    const index = await startOf(p);
    const pages = () => [...p.parts].filter((u) => /\/\d+\.json$/.test(u)).length;
    const total = index.total;
    ok(
      `at first almost nothing of the list is fetched (${pages()} of ${index.first.length} pages)`,
      pages() <= 2 && total > 1000,
    );
    await p.click('.top nav .word >> text=All games');
    await p.waitForTimeout(700);
    const first = await name();
    for (let i = 0; i < 12; i++) {
      await p.keyboard.press('PageDown');
      await p.waitForTimeout(30);
    }
    ok(
      'letters lead far into it',
      await p.until((was) => {
        const t = el('#name').textContent.trim();
        return t && t !== was && /^[KLM]/i.test(t.replace(/^the /i, ''));
      }, first),
    );
    await p.waitForTimeout(500);
    ok(
      `and only what is near where it stopped was fetched (${pages()} of ${index.first.length})`,
      pages() <= 26 && (await p.evaluate(() => document.querySelectorAll('.board').length)) >= 7,
    );
    const here = await name();
    await p.reload();
    await p.waitForSelector('html.ready #go');
    ok('a reload stands at the same game', (await name()) === here);
    // One by one over the end of a page: every game has its name, and none comes twice.
    const l = index.per * 3 - 4;
    await p.evaluate((at) => sessionStorage.setItem('jasm.at', JSON.stringify({ nth: at, section: 'All games' })), l);
    await p.reload();
    await p.waitForSelector('html.ready #go');
    const got = [];
    for (let i = 0; i < 8; i++) {
      got.push(await name());
      await p.keyboard.press('ArrowRight');
      await p.waitForTimeout(90);
    }
    const want = await p.evaluate(
      async ({ v, at }) => {
        const { isRecord, isStringList: isTexts } = await import('/raw/src/shared/guards.ts');
        const d: unknown = await (await fetch(`/catalog/${v}/names.json`)).json();
        if (!isRecord(d) || !isTexts(d.titles)) throw new Error('names.json has no titles');
        return d.titles.slice(at, at + 8);
      },
      { v: index.version, at: l },
    );
    ok('from page to page there is no seam', got.join('|') === want.join('|'));
    await p.keyboard.press('/');
    await p.waitForSelector('#hits li');
    await p.waitForTimeout(400);
    await p.mouse.move(700, 600);
    await p.mouse.move(700, 610);
    let behind = 0;
    const line = () => p.evaluate(() => +el('#hits [aria-selected=true]').id.slice(3));
    const was = await line();
    for (const [key, times] of [
      ['ArrowDown', 14],
      ['ArrowUp', 9],
    ] as const)
      for (let i = 0; i < times; i++) {
        await p.keyboard.press(key);
        await p.waitForTimeout(25);
        if (!(await p.chosen())) behind++;
      }
    ok(
      `the arrow keys lead through the search in sight, whatever the mouse rests on (${behind} times out of it)`,
      !behind && (await line()) === was + 5,
    );
    await p.shot('in-sight');
    await p.keyboard.press('Escape');
    await p.waitForTimeout(400);
    for (const [typed, is] of [
      ['zuma', /^Zuma$/],
      ['bouncetales', /^Bounce Tales/],
      ['assasins cred', /^Assassin/],
      ['colin mcrea', /^Colin McRae/i],
      ['prnce persia', /^Prince of Persia/i],
    ] as const) {
      await p.keyboard.press('/');
      await p.fill('#q', typed);
      await p.keyboard.press('Enter');
      await p.waitForSelector('#find', { state: 'hidden' });
      await p.until((r) => new RegExp(r, 'i').test(el('#name').textContent.trim()), is.source);
      ok(`“${typed}” finds ${await name()}`, is.test(await name()));
    }
    await p.keyboard.press('/');
    await p.fill('#q', 'qqqqqqqq');
    ok('what is not there is said', await p.until(() => /No game is called/.test(el('#none').textContent)));
    await p.fill('#q', 'asphlt');
    await p.until(() => document.querySelectorAll('#hits li').length > 2);
    await p.waitForTimeout(400);
    await p.shot('close-names');
    // Words that every object in JavaScript has something under.
    for (const typed of ['constructor', '__proto__']) {
      await p.fill('#q', 'qqqqqqqq');
      await p.until(() => /No game is called/.test(el('#none').textContent));
      await p.fill('#q', typed);
      ok(
        `“${typed}” is a word like any other`,
        await p.until(() => {
          const said = el('#none').textContent;
          return document.querySelector('#hits li') || (/No game is called/.test(said) && !/qqqq/.test(said));
        }),
      );
    }
    // One with few games has no letters along its shelf, and is drawn in another way.
    const small = await p.evaluate(async (v) => {
      const { isNumber, isRecord, isStringList: isTexts, listOf } = await import('/raw/src/shared/guards.ts');
      const d: unknown = await (await fetch(`/catalog/${v}/names.json`)).json();
      if (!isRecord(d) || !isTexts(d.makers) || !listOf(isNumber)(d.by)) throw new Error('names.json has no makers');
      const { makers, by } = d;
      const n = makers.map((_, i) => by.filter((x) => x === i).length);
      const i = makers.findIndex((m, k) => {
        const has = n[k] ?? 0;
        return has > 7 && has < 30 && /^[A-Z][a-z]{6,}$/.test(m);
      });
      return { few: makers[i], its: n[i] };
    }, index.version);
    const few = must(small.few, 'a maker with few games');
    const its = must(small.its, 'how many they are');
    await p.fill('#q', few);
    await p.until((m) => document.querySelector('#hits li')?.textContent.startsWith(m), few);
    await p.click('#hits li');
    ok(
      `a small maker shows its games: ${few}, ${its} of them`,
      await p.until((m) => el('.top nav').textContent.includes(m), few),
    );
    const theirs = new Set();
    for (let i = 0; i < its; i++) {
      theirs.add(await name());
      await p.keyboard.press('ArrowRight');
      await p.waitForTimeout(90);
    }
    ok(`and its shelf holds them (${theirs.size})`, theirs.size === its);
    await p.keyboard.press('Escape');
    await p.until((m) => !el('.top nav').textContent.includes(m), few);
    await p.keyboard.press('/');
    await p.fill('#q', 'gameloft');
    await p.until(() => /Gameloft/.test(document.querySelector('#hits li')?.textContent ?? ''));
    await p.click('#hits li');
    await p.waitForTimeout(600);
    ok('a maker shows its games', /Gameloft/.test(await p.says('.top nav')) && /Gameloft/.test(await p.says('#sub')));
    await p.shot('maker');
    for (let i = 0; i < 9; i++) await p.keyboard.press('ArrowRight');
    await p.waitForTimeout(700);
    ok('all of them its own', await soon(async () => /Gameloft/.test(await p.says('#sub')) && !!(await name())));
    const game = await name();
    await p.keyboard.press('Escape');
    await p.waitForTimeout(500);
    ok(
      'and the way back stands at the same game',
      await soon(async () => (await name()) === game && !/Gameloft/.test(await p.says('.top nav'))),
    );
    // The list may be a newer one than the page, or out of reach.
    const last = `**/catalog/*/${index.first.length - 3}.json`;
    p.mayMiss = true;
    await c.route(last, (r) => r.fulfill({ status: 404 }));
    await Promise.all([
      p.waitForEvent('load'),
      p.evaluate(
        (nth) => {
          sessionStorage.setItem('jasm.at', JSON.stringify({ nth, section: 'All games' }));
          location.reload();
        },
        (index.first.length - 3) * index.per + 50,
      ),
    ]);
    await p.waitForSelector('html.ready #sub', { state: 'attached' });
    ok('a newer list is offered', await p.until(() => /newer list/.test(el('#sub').textContent)));
  }),
  part('language', { ...WIDE, locale: 'en-GB' }, async (p, ok) => {
    const asked: string[] = [];
    const row = '#panel select[data-f=tongue]';
    const is = () =>
      p.evaluate((q) => {
        const s = document.querySelector(q);
        return s instanceof HTMLSelectElement ? s.options[s.selectedIndex]?.text : null;
      }, row);
    const title = (t: string) => p.until((t) => el('#game-title').textContent === t, t);
    p.on('request', (r) => {
      if (/archive\.org/.test(r.url())) asked.push(decodeURIComponent(r.url()));
    });
    const tune = async () => {
      await p.bar('#tune');
      await p.waitForTimeout(300);
    };
    const turn = async (l: string, yes = true) => {
      await p.selectOption(row, l);
      await p.click('[data-f=speak]');
      await p.waitForSelector('#ask[open]');
      const t = await p.says('#ask');
      await p.click(yes ? '#ask .key.lit' : '#ask .key:not(.lit)');
      return t;
    };
    await p.goto(site + '/play/driver-vegas/');
    await p.playing();
    await tune();
    await p.waitForTimeout(400);
    ok('a game in one language offers none', !(await p.$(row)));
    await p.goto(site + '/play/1-vs-100/');
    await p.playing();
    await tune();
    await p.waitForSelector(row);
    ok(
      `one in several says which it is in (${await is()})`,
      (await is()) === 'English' && !(await p.isVisible('[data-f=speak]')),
    );
    await p.shot('row');
    asked.length = 0;
    const said = await turn('it', false);
    await p.waitForTimeout(300);
    ok(
      'another is another copy, and that is said first',
      /in Italian/.test(said) &&
        /saves of its own/.test(said) &&
        /beginning/.test(said) &&
        !asked.length &&
        (await title('1 vs 100')),
    );
    await turn('it');
    const now = [
      await title('1Contro 100'),
      await p.playing(),
      asked.some((u) => /1Contro100/.test(u)),
      await p.until(() => el('#panel').hidden),
    ];
    ok(`it plays then (${now.join()})`, now.every(Boolean));
    ok('under the same address', query(p) === '/play/1-vs-100/');
    await p.waitForTimeout(1500);
    await tune();
    await p.waitForSelector(row);
    ok('and is what the row says', (await is()) === 'Italian');
    const back = await turn('en');
    const again = [
      /goes on where/.test(back),
      await title('1 vs 100'),
      await p.until(() => /Back where you left off/.test(el('.sill-mark').textContent)),
    ];
    ok(`the first goes on where it was left (${again.join()})`, again.every(Boolean));
    await tune();
    await p.waitForSelector(row);
    await turn('it');
    await title('1Contro 100');
    await p.playing();
    await p.waitForTimeout(600);
    await p.left();
    await p.waitForTimeout(1200);
    const shelf = await p.evaluate(() => el('#name').textContent);
    ok('the shelf has that one too', shelf === '1Contro 100');
    await p.goto(site + '/play/');
    await p.waitForSelector('html.ready #go');
    await p.waitForTimeout(500);
    ok(
      'and Recent has the game once',
      (await p.evaluate(async () => (await indexedDB.databases()).length > 0)) &&
        (await p.textContent('#name')) === '1Contro 100' &&
        !/1 vs 100/.test((await p.getAttribute('#next', 'aria-label')) ?? ''),
    );
    await p.goto(site + '/play/1-vs-100/');
    ok('its address leads to it from now on', (await title('1Contro 100')) && (await p.playing()));
    await p.goto(site + '/play/snake-iii/');
    await p.playing();
    await tune();
    await p.waitForSelector(row);
    asked.length = 0;
    const again2 = await turn('de');
    await p.waitForTimeout(400);
    ok(
      'a file with several languages starts again in another',
      /starts again/.test(again2) &&
        (await p.playing()) &&
        !asked.length &&
        (await p.evaluate(() => /"snake-iii":"de"/.test(localStorage.getItem('jasm.languages') ?? ''))),
    );
    await tune();
    await p.waitForSelector(row);
    ok('and says so', (await is()) === 'German');
    ok(
      'a game is told the language as its files spell it',
      (await p.evaluate(async () => {
        const { localeOf } = await import('/raw/src/emulator/machine/locale.ts');
        const zip = (...names: string[]) => {
          // no more than a directory of names
          const all = names
            .map((n) => {
              const b = new Uint8Array(46 + n.length);
              new DataView(b.buffer).setUint32(0, 0x02014b50, true);
              new DataView(b.buffer).setUint16(28, n.length, true);
              b.set(new TextEncoder().encode(n), 46);
              return [...b];
            })
            .flat();
          const end = new DataView(new ArrayBuffer(22));
          end.setUint32(0, 0x06054b50, true);
          end.setUint16(10, names.length, true);
          return new Uint8Array([...all, ...new Uint8Array(end.buffer)]).buffer;
        };
        const nokia = zip('A.class', 'lang.de', 'lang.es-ES', 'lang.pt-PT', 'lang.xx');
        return [
          localeOf(nokia, 'de'),
          localeOf(nokia, 'de-AT'),
          localeOf(nokia, 'es'),
          localeOf(nokia, 'pt-BR'),
          localeOf(nokia, 'fr'),
          localeOf(zip('A.class'), 'de'),
          localeOf(new ArrayBuffer(3), 'en-GB'),
        ].join(' ');
      })) === 'de de es-ES pt-PT fr-FR de-DE en-GB',
    );
    await p.goto(site + '/play/driver-la-undercover/');
    await p.playing();
    await tune();
    await p.waitForSelector(row);
    p.gone = true;
    await turn('ru');
    ok(
      'a copy that cannot be fetched leaves the game as it is',
      await p.until(() => /did not come/.test(document.querySelector('#ask h2')?.textContent ?? '')),
    );
    await p.click('#ask .key.lit');
    await p.waitForTimeout(300);
    ok(
      'with the panel as before',
      await soon(
        async () =>
          (await is()) === 'English' &&
          (await p.isVisible('#panel')) &&
          !(await p.evaluate(() => /driver/.test(localStorage.getItem('jasm.languages') ?? ''))),
      ),
    );
  }),
  part('links', WIDE, async (p, ok) => {
    for (const [what, to, title, then] of [['a game', '/play/zuma/', 'Zuma', '/play/zuma/']] as const) {
      await p.goto('about:blank');
      await p.goto(site + to);
      ok(what, (await p.playing()) && (await p.textContent('#game-title')) === title && query(p) === then);
    }
    // No other address leads to a game, least of all one that brings a place of its own.
    const asked = p.archive;
    for (const to of [
      '?game=zuma',
      '#/play/zuma',
      '?game=two-words&from=archive.org%2Fdetails%2Fshelf',
      '#/play/other?from=archive.org%2Fdetails%2Fshelf',
      '?game=zuma&from=github.com%2Fsomebody%2Fgames',
      '?game=https%3A%2F%2Fexample.com%2Fgame.jar',
      '?game=archive%2F..%2F..%2Fx.jar',
      '?jar=https%3A%2F%2Fexample.com%2Fgame.jar',
      '#https://example.com/game.jar',
    ]) {
      await p.goto('about:blank');
      await p.goto(site + '/play/' + to);
      await p.waitForSelector('html.ready', { state: 'attached' });
      await p.waitForTimeout(400);
      ok(
        `${to} opens the library and no game`,
        !(await p.isVisible('#play.shown')) && (await p.isVisible('#go')) && !/game=/.test(p.url()),
      );
    }
    ok('and asks nobody for one', p.archive - asked <= 9 * 5); // the previews of the popular games may
  }),
  // Each game's own page: what it says to those who do not run its script, and that it is the player all the same.
  part('pages', WIDE, async (p, ok) => {
    await p.goto(site + '/play/zuma/');
    const title = await p.title();
    ok(
      'a game’s page plays the game at once',
      (await p.playing()) && /^Zuma · /.test(title) && (await p.title()) === title,
    );
    await p.leave();
    ok(
      'the library has its own title again',
      (await p.until(() => /Play J2ME games/.test(document.title))) && query(p) === '/play/',
    );
    await p.click('#go');
    await p.playing();
    ok('and a game opened there gets the title of its page', (await p.title()) === title);
    const got = await p.evaluate(async (base) => {
      const {
        isBoolean: isFlag,
        isRecord,
        isString: isText,
        listOf,
        recordOf,
      } = await import('/raw/src/shared/guards.ts');
      const isTold = recordOf<Told>({ title: isText }, { maker: isText, adult: isFlag });
      const list: unknown = await (await fetch('/raw/catalog/archive.json')).json();
      if (!isRecord(list) || !listOf(isTold)(list.games)) throw new Error('archive.json is no list of games');
      const all = (await import('/raw/src/emulator/games/game-addresses.ts')).assignSlugs(list.games);
      const some = all.filter((g, i) => i % 457 === 0 || !/^[\x20-\x7e]*$/.test(g.title)).slice(0, 60);
      const adult = all.filter((g) => g.adult).slice(0, 5);
      const wrong: string[] = [];
      for (const g of [...some, ...adult]) {
        const r = await fetch(`${base}/play/${encodeURIComponent(g.slug)}/`);
        const d = new DOMParser().parseFromString(await r.text(), 'text/html');
        const says = d.querySelector('meta[name=description]')?.getAttribute('content') ?? '';
        if (
          !r.ok ||
          !d.title.startsWith(g.title + ' · ') ||
          !says.includes(g.title) ||
          d.querySelector('#name')?.textContent !== g.title ||
          (!g.adult && g.maker && !says.includes(g.maker)) ||
          (g.adult &&
            !(/for adults/.test(says) && d.querySelector('meta[name=robots]')?.getAttribute('content') === 'noindex'))
        )
          wrong.push(g.slug);
      }
      return { read: some.length + adult.length, wrong };
    }, base);
    ok(
      `${got.read} pages say what game they are${got.wrong.length ? ', not: ' + got.wrong.join(' ') : ''}`,
      got.read > 30 && !got.wrong.length,
    );
    p.mayMiss = true;
    await p.goto(site + '/play/no-such-game-at-all/');
    await p.waitForURL(/\/play\/$/);
    await p.waitForSelector('html.ready #go');
    ok('a name that is not on the list leads to the library', query(p) === '/play/');
  }),
  // A cover that is no longer wanted and the preview of the same game share one download.
  part('shared', WIDE, async (p, ok) => {
    const { promise, resolve: go } = Promise.withResolvers<void>();
    p.held = promise;
    await p.goto(site + '/raw/');
    const all = p.evaluate(
      async ({ size, sum }) => {
        const { findPreview: find } = await import('/raw/src/emulator/discovery/preview-finder.ts');
        const g: Parameters<typeof find>[0] = {
          id: 'site/a.jar',
          source: { kind: 'catalog', id: 'site', name: 'site', base: 'https://archive.org/download/x/' },
          file: 'https://archive.org/download/x/a.jar',
          title: 'A',
          size,
          sum,
          screen: '240x320',
        };
        const cover = new AbortController();
        const a = find(g, { signal: cover.signal });
        const b = find(g, { signal: new AbortController().signal });
        const end = (x: ReturnType<typeof find>) =>
          x.then(
            (n) => n.kind ?? 'nothing',
            (e: unknown) => (e instanceof Error ? e.name : String(e)),
          );
        setTimeout(() => cover.abort(), 200);
        const ends = Promise.all([end(a), end(b)]);
        const late = new AbortController();
        late.abort();
        return [...(await ends), await end(find({ ...g, id: 'site/b.jar' }, { signal: late.signal }))];
      },
      { size: route.length, sum },
    );
    await p.waitForTimeout(600);
    go();
    const [a, b, late] = await all;
    ok(`whoever gives up is let go (${a})`, a === 'AbortError');
    ok(`and the other still gets the picture (${b})`, b === 'play' || b === 'moving' || b === 'title');
    ok('nobody looks for one that is not wanted from the start', late === 'AbortError');
  }),
  part('only the list', WIDE, async (p, ok) => {
    p.false = Buffer.concat([route.subarray(0, -1), Buffer.from([1])]);
    await p.goto(site + '/play/zuma/?live=0');
    ok(
      'a file that is not the one on the list is not opened',
      await p.until(() => /not the right file/.test(el('#wait-say').textContent)),
    );
    ok(
      'nor kept',
      await p.evaluate(
        async () => !(await (await import('/raw/src/emulator/storage/database.ts')).keys('jars')).length,
      ),
    );
    p.false = Buffer.concat([route, route]);
    await p.goto('about:blank');
    await p.goto(site + '/play/zuma/?live=0');
    ok('nor one that is longer', await p.until(() => /not the right file/.test(el('#wait-say').textContent)));
    p.false = null;
    ok(
      'no address but the Archive’s is asked',
      await p.evaluate(async () => {
        const { downloadFromArchive } = await import('/raw/src/emulator/games/archive-download.ts');
        const { isAllowedResponseUrl: answers } = await import('/raw/src/emulator/games/allowed-hosts.ts');
        const sum = 'x';
        const size = 9;
        const no = (file: string, base = 'https://archive.org/download/x/') =>
          downloadFromArchive({ kind: 'catalog', id: 'x', name: 'x', base }, { file, sum, size }).then(
            () => false,
            (e: unknown) => e instanceof Error && /not from a place/.test(e.message),
          );
        return (
          (
            await Promise.all([
              no('https://example.com/a.jar'),
              no('https://archive.org.example.com/a.jar'),
              no('https://archive.org@example.com/a.jar'),
              no('https://archive.org:8080/a.jar'),
              no('a.jar', 'http://archive.org/'),
              no('a.jar', 'https://example.com/'),
            ])
          ).every(Boolean) &&
          answers('https://ia800100.us.archive.org/x') &&
          !answers('https://notarchive.org/x') &&
          !answers('https://archive.org.example.com/x')
        );
      }),
    );
    // A place that somebody added while that was possible is not asked any more.
    await p.evaluate(async () => {
      const store = await import('/raw/src/emulator/storage/database.ts');
      await store.put('kv', 'sources', [
        { id: 'bad', kind: 'github', name: 'bad', repo: 'x/y' },
        { id: 'worse', kind: 'catalog', name: 'worse', url: 'https://example.com/list.json' },
      ]);
    });
    await p.goto(site + '/play/?live=0');
    await p.waitForSelector('html.ready #go');
    await p.waitForTimeout(800);
    ok('places of earlier versions are gone', !p.elsewhere.length && !/bad|worse/.test(await p.says('.top nav')));
    p.mayBlock = true;
    ok(
      'and the browser itself refuses any other',
      (await p.evaluate(async () => {
        const no = (f: () => Promise<unknown>) =>
          f().then(
            () => false,
            () => true,
          );
        const script = (s: { src?: string; textContent?: string }) =>
          new Promise<boolean>((go) => {
            const e = document.createElement('script');
            Object.assign(e, s);
            e.onerror = () => go(true);
            e.onload = () => go(false);
            document.head.append(e);
            setTimeout(() => go(!globalThis.ran), 500);
          });
        return (
          (await no(() => fetch('https://example.com/a.jar'))) &&
          (await script({ src: 'https://example.com/a.js' })) &&
          (await script({ textContent: 'globalThis.ran = true' }))
        );
      })) && !p.elsewhere.length,
    );
    const r = await p.request.get(site + '/play/');
    const h = r.headers();
    ok(
      'and no other site may show this one in a frame',
      /frame-ancestors 'none'/.test(h['content-security-policy'] ?? '') && h['x-content-type-options'] === 'nosniff',
    );
  }),
  part('adult', WIDE, async (p, ok, c) => {
    const slug = await (async () => {
      await p.goto(site + '/play/?live=0');
      return must((await startOf(p)).first[4], 'the fifth page of the list');
    })();
    p.adult = slug;
    const asked = p.archive;
    await p.goto(site + `/play/${slug}/`);
    await p.waitForSelector('#ask[open]');
    await p.waitForTimeout(300);
    await p.shot('warning');
    ok(
      'a link to a game for adults warns first',
      /is for adults/.test(await p.says('#ask h2')) &&
        /18/.test(await p.says('#ask')) &&
        !(await p.isVisible('#play.shown')) &&
        (await p.evaluate(() => focused().textContent)) === 'Back',
    );
    await p.keyboard.press('Escape');
    await p.waitForTimeout(1500);
    ok(
      'Back leaves it in the library, with its mark and no preview',
      !(await p.isVisible('#play.shown')) &&
        query(p) === '/play/' &&
        /18\+/.test(await p.says('#sub')) &&
        !(await p.evaluate(
          () => el('.board.focus').matches('.live') || !!document.querySelector('.board.focus .photo.on'),
        )) &&
        p.archive - asked < 7,
    );
    await p.shot('mark');
    await p.click('#go');
    await p.yes();
    ok('who says so plays it', (await p.playing()) && query(p) === `/play/${slug}/`);
    const again = async (what: string, go: () => Promise<unknown>) => {
      await go();
      ok(what, (await p.playing()) && !(await p.isVisible('#ask[open]')) && query(p) === `/play/${slug}/`);
    };
    await again('and is not asked again after a reload', () => p.reload());
    await p.left();
    await p.waitForTimeout(1200);
    await again('nor when it is opened from the library again', () => p.click('#go'));
    const other = await c.newPage();
    await other.goto(site + `/play/${slug}/`);
    ok(
      'a link to it in another tab warns again, before it starts',
      (await other.waitForSelector('#ask[open]').then(
        () => true,
        () => false,
      )) && !(await other.isVisible('#play.shown')),
    );
    await other.close();
  }),
];
