import { part, WAIT, WIDE, at, forms, query, site, soon } from './visitor.ts';

declare global {
  /** Hands files to the page as the browser does for the installed app. */
  var launched: (p: { files: { getFile(): Promise<File> }[] }) => void;
  /** When a game was opened by its worker, and when the picture before it went. */
  var began: number;
  var bared: number;
}

export const files = [
  part('files', WIDE, async (p, ok) => {
    await p.addInitScript(() => {
      Object.defineProperty(window, 'launchQueue', {
        value: {
          setConsumer(f: typeof launched) {
            window.launched = f;
          },
        },
      });
      const W = Worker;
      globalThis.Worker = class extends W {
        constructor(...a: ConstructorParameters<typeof Worker>) {
          super(...a);
          if (/\/player-worker/.test(String(a[0])))
            this.addEventListener('message', ({ data }: MessageEvent<unknown>) => {
              if (typeof data === 'object' && data && 'type' in data && data.type === 'opened')
                globalThis.began = performance.now();
            });
        }
      };
    });
    await p.goto(site + '/play/');
    await p.waitForSelector('#go');
    await p.setInputFiles('#files', { name: 'Notes.txt', mimeType: 'text/plain', buffer: Buffer.from('no') });
    ok('what is no .jar is refused', /Only \.jar/.test(await p.yes()));
    await p.setInputFiles('#files', {
      name: 'Fake.jar',
      mimeType: 'application/java-archive',
      buffer: Buffer.from('no'),
    });
    ok('so is what only has the name of one', /can’t be opened/.test(await p.yes()));
    await p.setInputFiles('#files', {
      name: 'Hollow.jar',
      mimeType: 'application/java-archive',
      buffer: Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), Buffer.alloc(3000, 9)]),
    });
    await p.yes();
    ok('and one with no game in it', /can’t be opened/.test(await p.yes()));
    await p.setInputFiles('#files', forms);
    await p.waitForSelector('#ask[open]');
    await p.waitForTimeout(300);
    await p.shot('warning');
    await p.keyboard.press('Escape');
    await p.waitForTimeout(300);
    const kept = () =>
      p.evaluate(
        async () =>
          (await (await import('/raw/src/emulator/storage/database.ts')).keys('jars')).filter((k) =>
            k.startsWith('mine/'),
          ).length,
      );
    ok('a file is asked about, and Escape keeps it out', !(await p.isVisible('#ask')) && (await kept()) === 0);
    await p.setInputFiles('#files', forms);
    await p.yes();
    await p.waitForSelector('#ask .fit-size', { timeout: WAIT + 5000 });
    await p.waitForTimeout(300);
    await p.shot('size');
    await p.keyboard.press('Escape');
    await p.waitForTimeout(300);
    ok(
      'then comes the size of its screen, and Escape there keeps it out too',
      !(await p.isVisible('#ask')) && (await kept()) === 0,
    );
    await p.setInputFiles('#files', forms);
    await p.yes();
    await p.waitForSelector('#ask .fit-size', { timeout: WAIT + 5000 });
    await p.selectOption('#ask select', 'other');
    await p.fill('#ask .sides input >> nth=0', '200');
    await p.fill('#ask .sides input >> nth=1', '260');
    await p.keyboard.press('Tab');
    await p.selectOption('#ask select', '176x208');
    await p.waitForTimeout(700);
    ok(
      'another size is shown and used',
      await soon(async () =>
        /176 × 208/.test(
          await p.evaluate(() => el('#ask select', HTMLSelectElement).selectedOptions[0]?.textContent ?? ''),
        ),
      ),
    );
    await p.sized();
    ok(
      'an added file is on the shelf',
      await p.until(() => {
        const at: unknown = JSON.parse(sessionStorage.getItem('jasm.at') ?? '{}');
        return (
          document.querySelector('.board') && typeof at === 'object' && at && 'id' in at && /^mine/.test(String(at.id))
        );
      }),
    );
    ok(
      'and is what the file runs at',
      (await p.evaluate(async () => {
        const { isRecord } = await import('/raw/src/shared/guards.ts');
        const all = await (
          await import('/raw/src/emulator/storage/database.ts')
        ).getByPrefix('games', 'file/', isRecord);
        return all.map(([, g]) => g.screen).join();
      })) === '176x208',
    );
    await p.evaluate(() => {
      const w = el('#wait');
      const o = new MutationObserver(() => {
        if (w.classList.contains('gone')) {
          globalThis.bared = performance.now();
          o.disconnect();
        }
      });
      o.observe(w, { attributes: true });
    });
    await p.click('#go');
    ok('it plays', await p.playing());
    const late = await p.evaluate(() => Math.round(bared - began));
    ok(`and is not hidden by its picture once it runs (${late} ms)`, late < 700); // in between it may still be flying into place
    ok(
      'the phone’s own screens are part of the page',
      await p.until(() => {
        const r = document.querySelector('#holder > .ps:not([hidden])')?.getBoundingClientRect();
        const g = el('.glass').getBoundingClientRect();
        return r && Math.abs(r.width - g.width) < 2 && Math.abs(r.height - g.height) < 2;
      }),
    );
    await p.waitForTimeout(600);
    await p.shot('form');
    await p.click('.ps-row >> nth=1');
    await p.waitForTimeout(500);
    await p.click('.sill [data-key=softl]');
    ok('a soft key opens their menu', await p.until(() => document.querySelector('.ps-menu')?.textContent));
    await p.waitForTimeout(300);
    await p.shot('menu');
    await p.left();
    await p.waitForTimeout(1000);
    await p.evaluate(() => {
      const gone = () => Promise.reject(new DOMException('it is gone', 'NotFoundError'));
      launched({ files: [{ getFile: gone }] });
    });
    ok(
      'one that is gone by then is told of',
      await p.until(() => /could not be read/.test(document.querySelector('#ask[open]')?.textContent ?? '')),
    );
    await p.keyboard.press('Escape');
    await p.until(() => !el('#ask', HTMLDialogElement).open);
    await p.evaluate(async () => {
      const f = new File([await (await fetch('/raw/demo/red-route.jar')).arrayBuffer()], 'Red Route.jar');
      launched({ files: [{ getFile: async () => f }] });
    });
    await p.yes();
    ok('a game says which screen it was made for', /240 × 320/.test(await p.sized()));
    ok(
      'a file opened with the installed app plays',
      (await p.playing()) && /Red Route/.test(await p.says('#game-title')),
    );
    await p.reload();
    ok('and again after a reload', await p.playing());
    // The browser's own window for folders cannot be worked from here; a folder of its private files stands in for one.
    await p.goto(site + '/play/');
    await p.waitForSelector('#go');
    await p.evaluate(async () => {
      const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('Old phone', { create: true });
      const w = await (await d.getFileHandle('Red Route.jar', { create: true })).createWritable();
      await w.write(await (await fetch('/raw/demo/red-route.jar')).arrayBuffer());
      await w.close();
      window.showDirectoryPicker = async () => d;
    });
    const row = p.locator('#drawer .rows li', { hasText: 'Old phone' });
    const open = async () => {
      if (!(await p.isVisible('#drawer'))) await p.click('.add');
      await p.waitForSelector('#drawer .rows');
    };
    await open();
    await p.click('#drawer >> text=Choose a folder');
    await p.yes();
    await p.waitForFunction(() => !el('#drawer', HTMLDialogElement).open);
    await open();
    ok(
      'a folder is among the places games come from',
      (await row.count()) === 1 && /1 game/.test((await row.textContent()) ?? ''),
    );
    await row.locator('text=Remove').click();
    ok('and can be removed, once that is confirmed', /Remove .Old phone/.test(await p.yes()));
    await p.waitForTimeout(500);
    await open();
    ok('then it is gone', await soon(async () => (await row.count()) === 0));
  }),
  part('dropped', WIDE, async (p, ok, c) => {
    // Chrome's own drag events, as a file from the desktop gives them.
    const s = await c.newCDPSession(p);
    const txt = at('README.md');
    const jar = at('web/demo/red-route.jar');
    const drag = (type: 'dragEnter' | 'dragOver' | 'drop' | 'dragCancel', file: string, x = 900, y = 500) =>
      s.send('Input.dispatchDragEvent', { type, x, y, data: { items: [], files: [file], dragOperationsMask: 1 } });
    const hold = async (ms: number) => {
      for (let i = 0; i < ms / 100; i++) {
        await drag('dragOver', jar, 900 + i, 500);
        await p.waitForTimeout(100);
      }
    }; // it comes again and again while a file is held
    const held = () => p.evaluate(() => el('.hero').classList.contains('holding'));
    await p.goto(site);
    await p.waitForTimeout(600);
    await drag('dragEnter', jar);
    await drag('dragOver', jar);
    for (const x of [700, 300, 160, 900]) await drag('dragOver', jar, x, 300);
    ok('a file held over the page changes the first screen', await held()); // the words change in dots, which takes longer on a busy computer
    const told = async () => (await p.isVisible('.held-big')) && !(await p.isVisible('#title'));
    for (let i = 0; i < 12 && !(await told()); i++) {
      if (i > 3) await drag('dragEnter', jar);
      await hold(400);
    } // Chrome sometimes loses a made-up drag; then it comes in again
    ok('to say what to do', await told());
    await p.shot('held');
    await drag('dragCancel', jar);
    ok('taken away, all is as before', await p.until(() => !el('.hero').classList.contains('holding')));
    await p.waitForTimeout(700);
    ok('with its words', await soon(async () => (await p.isVisible('#title')) && !(await p.isVisible('.held-big'))));
    await p.evaluate(() => scrollTo({ top: 1800, behavior: 'instant' }));
    await drag('dragEnter', jar);
    let y: number | undefined;
    for (let i = 0; i < 10 && y !== 0; i++) {
      await hold(300);
      y = await p.evaluate(() => scrollY);
    }
    ok(`from further down the first screen comes (${y})`, (await held()) && y === 0);
    await drag('dragCancel', jar);
    ok('and goes', await p.until(() => scrollY === 1800));
    await p.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    await drag('dragEnter', txt);
    await drag('dragOver', txt);
    await drag('drop', txt);
    await p.waitForTimeout(700);
    ok('what is no .jar is refused', /not a \.jar/.test(await p.says('.sign')) && query(p) === '/' && !(await held()));
    await drag('dragEnter', jar);
    await drag('dragOver', jar);
    await drag('drop', jar);
    ok('a dropped .jar is asked about first', /^Open “.+\.jar”\?$/.test(await p.yes()));
    await p.sized();
    ok(
      'a .jar is played',
      (await p.playing()) && /Red Route/.test(await p.says('#game-title')) && /game=mine/.test(p.url()),
    );
    ok('and nothing of it was sent', p.archive === 0);
    await p.reload();
    ok('and again after a reload', await p.playing());
    await p.left();
    await p.waitForTimeout(1000);
    ok(
      'behind it is the library',
      await soon(async () => (await p.isVisible('#go')) && (await p.textContent('#name')) === 'Red Route'),
    );
    await p.goto(site);
    await p.waitForTimeout(600);
    let asked = 0;
    p.on('filechooser', () => asked++);
    for (const [x, y] of [
      [900, 500],
      [300, 300],
      [1000, 120],
      [700, 460],
      [100, 700],
    ] as const)
      await p.mouse.click(x, y);
    await p.waitForTimeout(300);
    ok('a click beside the sign asks for no file', !asked && query(p) === '/');
    await p.click('.sign');
    await p.waitForTimeout(300);
    ok('a click on it does', await soon(async () => asked === 1));
    await p.setInputFiles('#jar', [jar, forms]);
    await p.waitForURL(/play/);
    await p.waitForSelector('html.ready #go');
    await p.waitForSelector('#ask[open]');
    ok('of two files only the new one is asked about', /screens\.jar/.test(await p.yes()));
    await p.sized();
    await p.waitForFunction(() => /Added files/.test(el('.top nav').textContent)).catch(() => {});
    ok(
      'two files are put on the shelf',
      /Added files/.test(await p.says('.top nav')) && !(await p.isVisible('#play.shown')),
    );
  }),
  // What this browser kept may be damaged, or from a version that never was: the player still opens, with what it can use.
  part('damaged', WIDE, async (p, ok) => {
    await p.goto(site + '/play/?live=0');
    await p.waitForSelector('#go');
    await p.evaluate(async () => {
      localStorage.setItem('jasm.prefs', '{');
      localStorage.setItem('jasm.languages', '[1');
      sessionStorage.setItem('jasm.grown', 'no');
      sessionStorage.setItem('jasm.at', '[[');
      const store = await import('/raw/src/emulator/storage/database.ts');
      await store.put('kv', 'settings', {
        volume: 'loud',
        look: 'none of these',
        dead: null,
        keyboard: 7,
        pad: 'x',
        speed: -4,
        keypad: 'digits',
      });
      await store.put('kv', 'sources', 'none');
      await store.put('kv', 'keep', 'much');
    });
    await p.reload();
    ok('the library opens', await p.until(() => document.querySelector('html.ready') && el('#name').textContent));
    await p.click('#go');
    ok('and a game plays', await p.playing());
    for (const [k, v] of [
      ['jasm.grown', '{"a":1}'],
      ['jasm.at', '{"id":4,"section":[],"nth":"x"}'],
      ['jasm.at', '7'],
    ] as const)
      await p.evaluate(({ k, v }) => sessionStorage.setItem(k, v), { k, v });
    await p.evaluate(() => localStorage.setItem('jasm.prefs', '"text"'));
    await p.goto(site + '/play/?live=0');
    ok(
      'also when it is whole, but something else',
      await p.until(() => document.querySelector('html.ready') && el('#name').textContent),
    );
  }),
  part('storage', { ...WIDE, disk: true }, async (p, ok) => {
    await p.goto(site + '/404.html');
    ok(
      'large values are read back, all of them',
      await p.evaluate(async () => {
        const s = await import('/raw/src/emulator/storage/database.ts');
        const { isArrayBuffer: isBuffer } = await import('/raw/src/shared/guards.ts');
        const of = (n: number) => {
          const a = new Uint8Array(n);
          for (let i = 0; i < n; i += 65536) crypto.getRandomValues(a.subarray(i, i + 65536));
          return a.buffer;
        };
        const sizes = [1e3, 7e4, 3e5, 1e6, 5e6];
        await Promise.all(sizes.map((n) => s.put('states', 'big/' + n, of(n))));
        const all = Promise.all([
          ...sizes.map((n) => s.getUnchecked('states', 'big/' + n).then((v) => isBuffer(v) && v.byteLength === n)),
          s.getByPrefix('states', 'big/', isBuffer).then((v) => v.length === sizes.length),
          s
            .update('states', 'big/1000000', () => 1)
            .then(() => s.getUnchecked('states', 'big/1000000'))
            .then((v) => v === 1),
        ]);
        return Promise.race([all.then((v) => v.every(Boolean)), new Promise((no) => setTimeout(no, 5000, false))]);
      }),
    );
    // A game kept from the last visit, and a file left by the landing page for the player, both large.
    await p.goto(site);
    await p.evaluate(() => {
      const s = el('#play');
      s.scrollIntoView();
    });
    ok('a game plays on the first visit', await p.until(() => el('#play').dataset.state === 'playing'));
    await p.evaluate(async () => {
      const s = await import('/raw/src/emulator/storage/database.ts');
      await s.put('kv', 'dropped', [{ name: 'large.jar', bytes: new Uint8Array(5e6).buffer }]);
      sessionStorage.setItem('jasm.dropped', '1');
    });
    await p.goto(site + '/play/');
    ok(
      'the player opens with a large file handed over',
      await p.until(() => document.documentElement.classList.contains('ready')),
    );
    await p.goto(site);
    await p.locator('#play').scrollIntoViewIfNeeded();
    ok('and a game plays on the next visit', await p.until(() => el('#play').dataset.state === 'playing'));
  }),
  // Safari's engine: every page of a browser started like this is a private window.
  part('private Safari', { ...WIDE, apple: true }, async (p, ok) => {
    await p.goto(site + '/play/zuma/?live=0');
    ok('a game plays', await p.playing());
    await p.waitForTimeout(700);
    await p.keyboard.press('Escape');
    await p.click('#panel [data-f=tabSaves]');
    await p.click('[data-f=keep]');
    ok('a moment is kept', await p.until(() => document.querySelectorAll('.moments .moment').length === 1));
    ok('with its picture', await p.until(() => el('.moments img', HTMLImageElement).naturalWidth > 0));
    await p.click('.moments .moment');
    await p.yes();
    ok(
      'and can be gone back to',
      (await p.playing()) && (await p.until(() => /Back at the saved/.test(el('.sill-mark').textContent))),
    );
    await p.left();
    await p.waitForTimeout(1200);
    await p.goto(site + '/play/?live=0');
    await p.waitForSelector('html.ready #go');
    ok(
      'the game is among the recent ones',
      /Recent/.test(await p.says('.top nav')) && (await p.says('#name')) === 'Zuma',
    );
    await p.click('#go');
    ok(
      'and goes on where it was left',
      (await p.playing()) && (await p.until(() => /Back where you left/.test(el('.sill-mark').textContent))),
    );
    ok(
      'a write that fails says so',
      /Error|refused/.test(
        await p.evaluate(async () => {
          const s = await import('/raw/src/emulator/storage/database.ts');
          const was = IDBObjectStore.prototype.put;
          IDBObjectStore.prototype.put = function (_v, k) {
            return was.call(this, new Blob(['x']), k);
          };
          try {
            return await s.put('kv', 'x', { a: 1 }).then(() => 'kept', String);
          } finally {
            IDBObjectStore.prototype.put = was;
          }
        }),
      ),
    );
  }),
  part('moved', { ...WIDE, disk: true }, async (p, ok) => {
    // A game that was played, kept a moment, and then left the list under its old name; and one of which nothing is known any more.
    await p.goto(site + '/play/zuma/?live=0');
    await p.playing();
    await p.waitForTimeout(600);
    await p.keyboard.press('Escape');
    await p.click('#panel [data-f=tabSaves]');
    await p.click('[data-f=keep]');
    await p.waitForSelector('.moments .moment');
    await p.keyboard.press('Escape');
    await p.left();
    await p.waitForTimeout(900);
    await p.evaluate(async () => {
      const s = await import('/raw/src/emulator/storage/database.ts');
      const { isRecord, isString: isText } = await import('/raw/src/shared/guards.ts');
      const isGame = (v: unknown): v is { id: string } => isRecord(v) && isText(v.id);
      const [first] = await s.getByPrefix('games', 'seen/', isGame);
      if (!first) throw new Error('the game that was played is not kept');
      const [k, g] = first;
      const old = 'archive/Old/Gone.jar';
      const all = await s.getByPrefix('states', g.id + '/', isRecord);
      for (const [n, v] of all) {
        await s.put('states', old + n.slice(g.id.length), v);
        await s.remove('states', n);
      }
      await s.put('jars', old, await s.getUnchecked('jars', g.id));
      await s.put('saves', old, new Uint8Array([1, 2, 3]));
      await s.put('games', 'seen/' + old, { ...g, id: old, title: 'Gone', file: 'Old/Gone.jar', last: Date.now() });
      await s.put('games', 'seen/archive/Old/Lost.jar', {
        ...g,
        id: 'archive/Old/Lost.jar',
        title: 'Lost',
        file: 'Old/Lost.jar',
        sum: undefined,
        last: Date.now() + 5,
      });
      await s.remove('games', k);
      await s.remove('jars', g.id);
      await s.remove('saves', g.id);
      sessionStorage.clear();
      return g.id;
    });
    await p.goto(site + '/play/?live=0');
    await p.waitForSelector('html.ready #go');
    const name = await p.says('#name');
    ok(
      `a game that left the list is still among the recent ones (${name})`,
      name === 'Gone' && /Recent/.test(await p.says('.top nav')),
    );
    // Only this game counts: the library may just be fetching others for their pictures.
    let again = 0;
    p.on('request', (r) => {
      if (/^https:\/\/archive\.org\/.*zuma/i.test(r.url())) again++;
    });
    await p.goto(site + '/play/zuma/?live=0');
    ok('the entry that is the same file plays without another download', (await p.playing()) && !again);
    const kept = await p.evaluate(async () => {
      const s = await import('/raw/src/emulator/storage/database.ts');
      const { isRecord, isString: isText } = await import('/raw/src/shared/guards.ts');
      const seen = await s.getByPrefix('games', 'seen/', isRecord);
      const now = seen.find(([, g]) => g.title !== 'Lost')?.[1];
      if (!now || !isText(now.id)) throw new Error('the game is not among those that were played');
      const save = await s.getUnchecked('saves', now.id);
      return {
        n: seen.length,
        old: (
          await Promise.all(
            (['jars', 'saves', 'states'] as const).map(async (t) =>
              (await s.keys(t)).filter((k) => /Gone/.test(k)).map((k) => t + ' ' + k),
            ),
          )
        ).flat(),
        save: save instanceof Uint8Array ? save.length : 0,
        moments: (await s.getByPrefix('states', now.id + '/', isRecord)).length,
        jar: !!(await s.getUnchecked('jars', now.id)),
        sum: now.sum,
      };
    });
    ok(
      `and has its save, its moments and its file (${JSON.stringify(kept)})`,
      kept.n === 2 && !kept.old.length && kept.save > 0 && kept.moments >= 1 && kept.jar && !!kept.sum,
    );
    await p.waitForTimeout(500);
    await p.keyboard.press('Escape');
    await p.click('#panel [data-f=tabSaves]');
    await p.click('.moments .moment >> nth=0');
    await p.yes();
    ok('from its moment too', (await p.playing()) && !(await p.isVisible('#wait b')));
    // Left off at a size the list has corrected since.
    await p.left();
    await p.waitForTimeout(1200);
    const size = await p.evaluate(async () => {
      const s = await import('/raw/src/emulator/storage/database.ts');
      const { isRecord } = await import('/raw/src/shared/guards.ts');
      const all = (await s.getByPrefix('states', '', isRecord)).filter(([, x]) => x.auto);
      for (const [k, x] of all) await s.put('states', k, { ...x, size: '100x100' });
      return all.length;
    });
    await p.click('#go');
    ok(
      'a place left off at another size is not gone back to',
      size === 1 && (await p.playing()) && (await p.until(() => /right size/.test(el('.sill-mark').textContent))),
    );
    ok(
      'but kept',
      (await p.evaluate(async () => {
        const { isRecord } = await import('/raw/src/shared/guards.ts');
        const all = await (await import('/raw/src/emulator/storage/database.ts')).getByPrefix('states', '', isRecord);
        return all.filter(([, x]) => !x.auto && x.size === '100x100').length;
      })) === 1,
    );
    await p.shot('size');
  }),
];
