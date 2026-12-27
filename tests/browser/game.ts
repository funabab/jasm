import type { Page } from 'playwright-core';
import type { Message, WorkerMessages } from '../../web/src/emulator/messages.ts';
import type { Guard } from '../../web/src/shared/guards.ts';
import { isBoolean, isNumber, isString, listOf, recordOf } from '../../web/src/shared/guards.ts';
import { must } from '../../tools/lib/args.ts';
import { atOwn } from './controller.ts';
import { part, PHONE, WAIT, WIDE, forms, site, soon } from './visitor.ts';

declare global {
  /** What a game was sent: keys that went down, and touches with what, x and y. */
  var toGame: (number | [what: number, x: number, y: number])[];
  /** How games were opened, one after the other. */
  var opened: ('led' | 'left off' | 'new')[];
  /** The controller of the part `dialog`; as in controller.ts. */
  var hold: (i: number, on: boolean) => void;
  var reads: number;
}

const isNumbers = listOf(isNumber);
const isPoint: Guard<[number, number]> = (v): v is [number, number] => isNumbers(v) && v.length === 2;
/** What a page of the part `sound` tells of itself. */
interface Heard {
  sound?: string;
  loud?: boolean;
  /** What the button for the sound does, and where it is. */
  does?: string;
  at?: [number, number];
  plays?: boolean;
  /** The game goes on where it was left. */
  back?: boolean;
}
const isHeard = recordOf<Heard>(
  {},
  { sound: isString, loud: isBoolean, does: isString, at: isPoint, plays: isBoolean, back: isBoolean },
);

export const game = [
  // Red Route stands in for a game drawn sideways: it is upright itself, so here it is seen lying down.
  part('sideways', PHONE, async (p, ok, c) => {
    await c.addInitScript(() => {
      const send = Worker.prototype.postMessage;
      globalThis.toGame = [];
      Worker.prototype.postMessage = function (m: Message<WorkerMessages>, ...a: unknown[]) {
        if (m?.type === 'key' && m.down === true) toGame.push(m.code);
        if (m?.type === 'pointer') toGame.push([m.what, Math.round(m.x), Math.round(m.y)]);
        Reflect.apply(send, this, [m, ...a]);
      };
    });
    await p.goto(site + '/play/amazing-cowboy/');
    await p.playing();
    await p.waitForTimeout(800);
    const box = (q: string) =>
      p.evaluate((q) => {
        const r = el(q).getBoundingClientRect();
        return { x: r.left, y: r.top, w: r.width, h: r.height, r: r.right, b: r.bottom };
      }, q);
    const sent = async (f: () => Promise<void>) => {
      await p.evaluate(() => {
        toGame.length = 0;
      });
      await f();
      await p.waitForTimeout(120);
      return p.evaluate(() => JSON.stringify(toGame));
    };
    const key = (k: string) => sent(() => p.keyboard.press(k, { delay: 60 }));
    const up = await box('.glass');
    ok('a game drawn sideways stands upright, and wide', Math.abs(up.w / up.h - 4 / 3) < 0.02 && up.w > 370);
    await p.shot('upright');
    ok(
      'its arrows are turned with it',
      (await key('ArrowUp')) + (await key('ArrowRight')) + (await key('ArrowDown')) + (await key('ArrowLeft')) ===
        '[-4][-2][-3][-1]',
    );
    ok('and its digits', (await key('2')) + (await key('1')) + (await key('5')) === '[54][51][53]');
    ok('the soft keys change places', (await key('q')) + (await key('e')) === '[-7][-6]');
    // The upper left of what is seen is the upper right of what the game draws.
    const touch = async (x: number, y: number) => {
      const all: unknown = JSON.parse(await sent(() => p.mouse.click(x, y)));
      const first: unknown = Array.isArray(all) ? all[0] : undefined;
      return isNumbers(first) ? first.slice(1) : undefined;
    };
    const near = (a: number[] | undefined, x: number, y: number) => isPoint(a) && Math.hypot(a[0] - x, a[1] - y) < 4;
    ok('a touch lands where it is seen', near(await touch(up.x + up.w * 0.1, up.y + up.h * 0.1), 216, 32));
    ok('a phone that has no full screen for pages has the button all the same', await p.isVisible('#full'));
    await p.tap('#full');
    await p.waitForTimeout(500);
    const wide = await box('.glass');
    const all = await Promise.all(
      [
        '.ring',
        '.digits',
        '[data-key=softl]',
        '[data-key=softr]',
        '#leave',
        '#pause',
        '#keep',
        '#loud',
        '#tune',
        '#full',
      ].map(box),
    );
    const nth = (i: number) => must(all[i], `key ${i}`);
    const ring = nth(0);
    ok(
      'in full screen it lies across the whole display',
      (await p.evaluate(() => document.documentElement.classList.contains('spun'))) && wide.h > up.w * 1.2,
    );
    await p.shot('across');
    ok(
      'with every key and tool beside the game and on the page',
      all.every(
        (r) =>
          r.w > 20 &&
          r.x >= -0.5 &&
          r.y >= -0.5 &&
          r.r <= 390.5 &&
          r.b <= 844.5 &&
          (r.b <= wide.y + 1 || r.y >= wide.y + wide.h - 1),
      ),
    );
    ok(
      'arrows and soft keys on one side, digits on the other',
      [0, 2, 3].every((i) => nth(i).b <= wide.y + 1) && nth(1).y >= wide.y + wide.h - 1,
    );
    ok(
      'a touch still lands where it is seen',
      near(await touch(wide.r - wide.w * 0.1, wide.y + wide.h * 0.1), 216, 32),
    );
    ok(
      'the arrows on the screen too',
      (await sent(() => p.touchscreen.tap(ring.r - 14, ring.y + ring.h / 2))) === '[-4]',
    );
    await p.tap('#tune');
    await p.waitForTimeout(500);
    await p.locator('[data-f=over]').click();
    await p.waitForSelector('#ask[open]');
    await p.waitForTimeout(300);
    const dlg = await box('#ask');
    ok('a question lies the same way', dlg.h > dlg.w && dlg.x >= 0 && dlg.r <= 390 && dlg.y >= 0 && dlg.b <= 844);
    await p.shot('asked');
    await p.click('#ask button:first-of-type');
    await p.locator('[data-f=turnnone]').click();
    await p.waitForTimeout(400);
    ok(
      'turned off by hand it is as it was drawn',
      await p.evaluate(() => {
        const g = el('.glass');
        return g.offsetWidth < g.offsetHeight;
      }),
    );
    await p.locator('[data-f=done]').click();
    await p.waitForTimeout(300);
    ok('with the keys of the phone', (await key('ArrowUp')) + (await key('q')) === '[-1][-6]');
    await p.tap('#full');
    await p.waitForTimeout(400);
    ok(
      'back out of full screen',
      await soon(async () => !(await p.evaluate(() => document.documentElement.classList.contains('spun')))),
    );
    await p.reload();
    await p.playing();
    await p.waitForTimeout(500);
    ok(
      'the choice is kept',
      await soon(
        async () =>
          await p.evaluate(() => {
            const g = el('.glass');
            return g.offsetWidth < g.offsetHeight;
          }),
      ),
    );
    // A file of one's own, about which nobody knows anything.
    await p.goto(site + '/play/');
    await p.setInputFiles('#files', forms);
    await p.yes();
    await p.sized();
    await p.until(atOwn);
    await p.click('#go');
    await p.playing();
    await p.waitForTimeout(500);
    await p.tap('#tune');
    await p.waitForTimeout(400);
    await p.locator('[data-f=turncw]').click();
    await p.waitForTimeout(300);
    ok(
      'one of one’s own is turned by hand',
      await p.evaluate(() => {
        const g = el('.glass');
        return g.offsetWidth > g.offsetHeight;
      }),
    );
    await p.locator('[data-f=done]').click();
    await p.waitForTimeout(200);
    ok('the phone’s own screens keep their keys', (await key('ArrowUp')) === '[-1]');
    await p.shot('own');
  }),
  // A game taken up where it was left plays at once, and the browser keeps it silent until somebody does something. What this
  // script asks a page counts as that, so here the page tells by itself how it is.
  part('sound', WIDE, async (p, ok, c) => {
    await p.goto(site + '/play/zuma/?live=0');
    await p.playing();
    await p.waitForTimeout(2500);
    await p.leave();
    await p.until(() => el('#play').hidden);
    await p.close();
    const acts: [string, ((q: Page) => Promise<void>) | null][] = [
      ['a click on the game', (q) => q.mouse.click(720, 450)],
      ['a key', (q) => q.keyboard.press('ArrowLeft')],
      ['its button', null],
      ['the key M', (q) => q.keyboard.press('m')],
    ];
    for (const [what, act] of acts) {
      const q = await c.newPage();
      let now: Heard = {};
      q.on('console', (m) => {
        if (!m.text().startsWith('{"sound"')) return;
        const d: unknown = JSON.parse(m.text());
        if (isHeard(d)) now = d;
      });
      await q.addInitScript(() => {
        let ear: AnalyserNode | undefined;
        let ctx: BaseAudioContext | undefined;
        AudioNode.prototype.connect = new Proxy(AudioNode.prototype.connect, {
          apply(connect, from: AudioNode, a: unknown[]) {
            if (a[0] instanceof AudioDestinationNode && !ear) {
              ctx = from.context;
              ear = ctx.createAnalyser();
              Reflect.apply(connect, from, [ear]);
            }
            const to: unknown = Reflect.apply(connect, from, a);
            return to;
          },
        });
        setInterval(() => {
          const b = document.querySelector('#loud');
          const d = new Float32Array(2048);
          ear?.getFloatTimeDomainData(d);
          const r = b?.getBoundingClientRect();
          console.log(
            JSON.stringify({
              sound: ctx?.state,
              loud: Math.max(...d) > 0.001,
              does: b?.getAttribute('aria-label'),
              plays: !!document.querySelector('#play.shown #wait.gone'),
              back: /left off/.test(document.querySelector('.sill-mark')?.textContent ?? ''),
              at: r && [r.x + r.width / 2, r.y + r.height / 2],
            }),
          );
        }, 100);
      });
      const until = async (f: (n: Heard) => unknown) => {
        for (let i = 0; i < WAIT / 150; i++) {
          if (f(now)) return true;
          await new Promise((go) => setTimeout(go, 100));
        }
        console.log(now);
        return false;
      };
      await q.goto(site + '/play/zuma/');
      const silent = await until((n) => n.plays && n.back && n.sound === 'suspended' && n.does === 'Sound on');
      await new Promise((go) => setTimeout(go, 700));
      const still = now.sound === 'suspended';
      if (act) await act(q);
      else {
        await q.mouse.move(700, 20);
        await new Promise((go) => setTimeout(go, 500));
        await q.mouse.click(...must(now.at, 'the button for the sound'));
      }
      ok(
        `a game gone on with is silent at first, and ${what} brings its sound`,
        silent && still && (await until((n) => n.sound === 'running' && n.does === 'Mute' && n.loud)),
      );
      await q.close();
    }
  }),
  ...['from the beginning', 'from the beginning by touch'].map((name, k) =>
    part(name, k ? PHONE : WIDE, async (p, ok, c) => {
      // The sign shows play, led there by keys pressed out of sight. Whoever presses Play begins at the title and the questions of the game.
      await c.addInitScript(() => {
        globalThis.opened = [];
        const post = Worker.prototype.postMessage;
        Worker.prototype.postMessage = function (m: Message<WorkerMessages>, ...o: unknown[]) {
          if (m?.type === 'open') opened.push(m.opening ? 'led' : m.moment ? 'left off' : 'new');
          Reflect.apply(post, this, [m, ...o]);
        };
      });
      const last = () => p.evaluate(() => opened.at(-1));
      await p.goto(site + '/play/');
      ok(
        'the sign shows a game that plays',
        (await p.until(() => document.querySelector('.board.focus.live'))) && (await last()) === 'led',
      );
      await (k ? p.tap('#go') : p.click('#go'));
      ok('Play begins it anew', (await p.playing()) && (await last()) === 'new');
      await p.waitForTimeout(1500);
      await p.shot('begun');
      if (!k) await p.leave();
      else await p.tap('#leave');
      await p.waitForTimeout(1500);
      await p.click('#go');
      ok('left and opened again, it goes on where it was', (await p.playing()) && (await last()) === 'left off');
      await p.goto(site + '/play/metal-slug/');
      ok('a game opened by its address begins at its beginning', (await p.playing()) && (await last()) === 'new');
    }),
  ),
  part('dialog', WIDE, async (p, ok, c) => {
    await c.addInitScript(() => {
      const pad = newPad('Xbox');
      globalThis.hold = (i, on) => {
        pad.buttons[i] = { pressed: on, value: +on };
      };
      globalThis.reads = 0;
      playPads(() => {
        reads++;
        return [pad];
      });
    });
    const button = (i: number) =>
      p.evaluate(async (i) => {
        for (const on of [true, false]) {
          hold(i, on);
          const had = reads;
          do await new Promise(requestAnimationFrame);
          while (reads === had);
        }
      }, i);
    const cell = (f: string) => p.textContent(`#panel [data-f="${f}"]`);
    const is = (f: string, t: string | null) =>
      p.until(({ f, t }) => document.querySelector(`#panel [data-f="${f}"]`)?.textContent === t, { f, t });
    const open = (f: string) => p.click(`#panel [data-f="${f}"]`);
    const shut = () => p.until(() => !el('#ask', HTMLDialogElement).open);
    await p.goto(site + '/play/zuma/?live=0');
    await p.playing();
    await p.click('#glass, .glass', { force: true });
    await p.keyboard.press('Escape');
    await p.click('text=Controls');
    await p.click('[data-f=boardkeyboard]');
    const had = await cell('keyboardsoftl');
    await open('keyboardsoftl');
    await p.waitForSelector('#ask[open]');
    await p.waitForTimeout(300);
    await p.shot('key');
    ok(
      'changing a key opens a dialog of its own',
      /Press a key for Left soft key/.test(await p.says('#ask')) &&
        (await p.evaluate(() => {
          const r = el('#ask').getBoundingClientRect();
          const b = el('#panel .bind').getBoundingClientRect();
          return r.height < 400 && b.height < 60;
        })),
    );
    await p.keyboard.press('Escape');
    ok(
      'Escape closes it and leaves the settings open, and the key as it was',
      (await shut()) && (await p.isVisible('#panel')) && (await cell('keyboardsoftl')) === had,
    );
    ok('back where one was', (await p.evaluate(() => focused().dataset.f)) === 'keyboardsoftl');
    await open('keyboardsoftl');
    await p.click('#ask >> text=Cancel');
    ok('Cancel does the same', (await shut()) && (await cell('keyboardsoftl')) === had);
    await open('keyboardsoftl');
    await p.keyboard.press('KeyZ');
    ok('a key takes the place', await is('keyboardsoftl', 'Z'));
    await open('keyboardsoftl');
    await p.keyboard.press('Tab');
    ok('so does Tab', await is('keyboardsoftl', 'Tab'));
    await open('keyboardsoftl');
    await p.keyboard.press('Digit5');
    await p.waitForFunction(() => /Use 5/.test(document.querySelector('#ask h2')?.textContent ?? ''));
    await p.waitForTimeout(250);
    await p.shot('taken');
    await p.keyboard.press('Enter');
    ok(
      'one that has a job asks, and Enter alone changes nothing',
      (await shut()) && (await cell('keyboardsoftl')) === 'Tab',
    );
    await open('keyboardsoftl');
    await p.keyboard.press('Digit5');
    await p.waitForFunction(() => /Use 5/.test(document.querySelector('#ask h2')?.textContent ?? ''));
    await p.yes();
    ok('and moves when told to', (await is('keyboardsoftl', '5')) && !/(^|, )5/.test((await cell('keyboard5')) ?? ''));
    await open('keyboardsoftl');
    await p.click('#ask >> text=Clear');
    ok('Clear leaves none', await is('keyboardsoftl', 'None'));
    // The controller's half: a button is chosen, then what it does.
    await open('boardpad');
    const does = async (f: string, t: string) => is(f, t);
    const now = () =>
      p.evaluate(() => {
        const e = focused();
        return e.dataset.job ?? e.dataset.f;
      });
    ok(
      'a controller has a drawing and a row for each button',
      (await p.isVisible('.pad-drawing')) && (await p.locator('.pad-rows button').count()) === 15,
    );
    await p.shot('pad');
    await button(2);
    ok('a button leads to its row', (await now()) === 'padb2');
    await button(13);
    ok('down from it is the row below', (await now()) === 'padb4');
    await button(12);
    await button(0);
    await p.waitForSelector('#ask[open]');
    await p.waitForTimeout(250);
    await p.shot('button');
    ok('the dialog begins at the key it works', await soon(async () => (await now()) === 'star'));
    await button(1);
    ok('B leaves it as it was', (await shut()) && (await does('padb2', '*')));
    await button(0);
    await p.waitForSelector('#ask[open]');
    for (const i of [12, 12, 12, 12, 12, 14, 12]) await button(i);
    ok('the keys lie as on a phone', (await now()) === 'softl');
    await button(0);
    ok('A takes one', (await shut()) && (await does('padb2', 'Left soft key')) && (await now()) === 'padb2');
    const on = (k: string) => p.evaluate((k) => els(`#play [data-key="${k}"] .pm`, Element).length, k);
    ok('and the keypad shows it', (await on('star')) === 0 && (await on('softl')) === 2);
    await open('padr');
    await p.click('#ask [data-job=arrows]');
    ok('a stick is changed as one', (await does('padr', 'Arrows')) && (await on('2')) === 0);
    await open('reset');
    await p.yes();
    ok('the controls can be reset', (await does('padb2', '*')) && (await on('2')) === 1);
    await open('boardkeyboard');
    ok('the keyboard too', await is('keyboardsoftl', had));
    await p.click('#panel >> text=Saves');
    await p.click('[data-f=keep]');
    await p.waitForSelector('.moments .moment');
    await p.click('.moments >> text=Delete');
    await p.waitForSelector('#ask[open]');
    await p.waitForTimeout(250);
    await p.shot('delete');
    await button(1);
    ok('a moment is not deleted by B', (await shut()) && (await p.locator('.moments .moment').count()) === 1);
    await p.click('.moments >> text=Delete');
    await p.yes();
    ok('but by Delete', await p.until(() => !document.querySelector('.moments .moment')));
    await p.click('#panel >> text=Game');
    await p.click('[data-f=over]');
    ok('starting over is asked', /Start over/.test(await p.yes()) && (await p.playing()));
    await p.keyboard.press('Escape');
    if (!(await p.isVisible('#panel'))) await p.keyboard.press('Escape');
    await p.click('#panel >> text=Game');
    ok('Automatic names its size', /Automatic, \d+ × \d+/.test(await p.says('#panel [data-f=screen] option')));
    await p.selectOption('#panel [data-f=screen]', '176x182');
    ok('a size waits for its button', (await p.isVisible('[data-f=resize]')) && !(await p.isVisible('#ask')));
    await p.locator('.sized', { hasText: 'Screen size' }).scrollIntoViewIfNeeded();
    await p.shot('screen');
    await p.click('[data-f=resize]');
    await p.yes();
    ok('and is kept', await p.until(() => els('#panel [data-f=screen]', HTMLSelectElement)[0]?.value === '176x182'));
  }),
  part('phone', PHONE, async (p, ok) => {
    await p.goto(site + '/play/zuma/');
    ok('a game plays', await p.playing());
    await p.waitForTimeout(500);
    await p.shot('game');
    const share = await p.evaluate(() => el('.glass').getBoundingClientRect().width / innerWidth);
    ok(`it is as wide as the phone (${Math.round(share * 100)}%)`, share > 0.94);
    await p.tap('#tune');
    await p.waitForTimeout(500);
    await p.shot('settings');
    await p.tap('text=Controls');
    await p.tap('[data-f=keyboardfire]');
    await p.waitForTimeout(400);
    await p.shot('dialog');
    ok(
      'the dialog fits',
      await soon(
        async () =>
          await p.evaluate(() => {
            const r = el('#ask').getBoundingClientRect();
            return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
          }),
      ),
    );
    await p.tap('#ask >> text=Cancel');
    await p.tap('#tune');
    await p.tap('#leave');
    await p.waitForTimeout(1200);
    await p.shot('shelf');
    ok('nothing is wider than the page', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await p.goto(site);
    await p.waitForTimeout(800);
    await p.shot('landing');
    ok('nor on the landing page', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }),
];
