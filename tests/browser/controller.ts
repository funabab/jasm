import type { Message, WorkerMessages, PageMessages } from '../../web/src/emulator/messages.ts';
import type { Pad } from './page-helpers.ts';
import { part, PHONE, WAIT, WIDE, forms, site, soon } from './visitor.ts';

/** The worker of a game, and how it is sent something when nobody listens. */
interface Heard extends Worker {
  own?: Worker['postMessage'];
}
declare global {
  /** What the part `controller` has within reach: `lit` is how many hold the display on, `keys` what the game was sent. */
  var test: {
    pad: Pad;
    lit: number;
    rumbled?: number;
    workers: Heard[];
    keys: string[];
    hold: (i: number, on: boolean) => void;
    say: (data: Message<PageMessages>) => void;
  };
  /** Holds a button of the controller down or lets it go, pushes its right stick, and how often the page has looked at it. */
  var hold: (i: number, on: boolean) => void;
  var stick: (x: number) => void;
  var reads: number;
}

/** Whether the game chosen in the library is one of the visitor's own; for `until`. */
export const atOwn = (): boolean => {
  const at: unknown = JSON.parse(sessionStorage.getItem('jasm.at') ?? '{}');
  return typeof at === 'object' && at !== null && 'id' in at && /^mine/.test(String(at.id));
};

export const controller = [
  part('controller', WIDE, async (p, ok, c) => {
    // A made-up controller and display, and the emulator's worker within reach, to send what a game would.
    await c.addInitScript(() => {
      const pad = Object.assign(newPad('Xbox'), {
        vibrationActuator: {
          playEffect: async (_kind: string, o: GamepadEffectParameters) => {
            test.rumbled = o.duration;
          },
        },
      });
      globalThis.test = {
        pad,
        lit: 0,
        workers: [],
        keys: [],
        hold: (i, on) => {
          pad.buttons[i] = { pressed: on, value: +on };
        },
        say: (data) => {
          const w = test.workers.at(-1);
          if (!w?.onmessage) throw new Error('no game listens');
          w.onmessage(new MessageEvent('message', { data }));
        },
      };
      playPads(() => [pad]);
      Object.defineProperty(navigator, 'wakeLock', {
        value: {
          request: async () => {
            test.lit++;
            const l = Object.assign(new EventTarget(), {
              release: async (): Promise<void> => {
                test.lit--;
                l.dispatchEvent(new Event('release'));
              },
            });
            return l;
          },
        },
      });
      const W = Worker;
      globalThis.Worker = class extends W {
        constructor(...a: ConstructorParameters<typeof Worker>) {
          super(...a);
          if (/\/player-worker/.test(String(a[0]))) test.workers.push(this);
        }
      };
    });
    // Controllers are read once a frame, and on a busy computer 80 ms may pass without one.
    const seen = (ms: number) =>
      p.evaluate(async (ms) => {
        await new Promise((go) => setTimeout(go, ms));
        for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
      }, ms);
    const press = async (i: number, ms = 80) => {
      await p.evaluate((n) => test.hold(n, true), i);
      await seen(ms);
      await p.evaluate((n) => test.hold(n, false), i);
      await seen(80);
    };
    await p.goto(site + '/play/zuma/?live=0');
    ok('a game plays', await p.playing());
    ok('the display stays on', (await p.evaluate(() => test.lit)) === 1);
    await press(0);
    await p.evaluate(() => {
      test.say({ type: 'vibrate', ms: 90 });
      test.say({ type: 'openUrl', url: 'https://example.com/more' });
    });
    ok('the controller rumbles', (await p.evaluate(() => test.rumbled)) === 90);
    ok(
      'a page the game asks for is named, not opened or linked',
      /example\.com/.test(await p.says('.sill-mark')) &&
        !(await p.locator('a[href*=example]').count()) &&
        c.pages().length === 1,
    );
    await press(16);
    ok(
      'its middle button opens the settings, and the display may go off',
      (await p.isVisible('#panel')) && (await p.evaluate(() => test.lit)) === 0,
    );
    const at = () => p.evaluate(() => focused().dataset.f);
    ok(
      'its marks are on the keys it works',
      await p.evaluate(
        () =>
          ['.word.search', '#go', '.digits [data-key="5"]', '.ring .ok', '.sill [data-key=softl]', '.tools'].every(
            (s) => document.querySelector(s + ' .pm'),
          ) && el('.digits [data-key="2"] .pm').textContent === 'R',
      ),
    );
    const first = await at();
    await press(13, 900);
    const far = await at();
    ok(
      `a held direction goes on (${first} to ${far})`,
      await p.evaluate(
        ([a, b]) => {
          const all = els('#panel :is(button, input, select, summary)')
            .filter((x) => x.checkVisibility())
            .map((x) => x.dataset.f);
          return all.indexOf(b) - all.indexOf(a) > 2;
        },
        [first, far],
      ),
    );
    for (let i = 0; i < 4; i++) await press(5);
    await p.focus('#panel input[type=range]');
    const was = +(await p.inputValue('#panel input[type=range]'));
    await press(14);
    ok(
      'left and right move a slider',
      +(await p.inputValue('#panel input[type=range]')) < was && (await at()) === 'volume',
    );
    await press(9);
    await p.waitForTimeout(500);
    ok('Menu closes the settings', await soon(async () => !(await p.isVisible('#panel'))));
    await press(9);
    await p.waitForTimeout(400);
    ok('and opens them', await soon(async () => await p.isVisible('#panel')));
    await press(1);
    await p.waitForTimeout(500);
    ok(
      'and B goes back to the game',
      await soon(async () => !(await p.isVisible('#panel')) && (await p.evaluate(() => test.lit)) === 1),
    );
    const keysOf = async (x: number, y: number) => {
      await p.evaluate(
        ({ x, y }) => {
          test.keys = [];
          const w = test.workers.at(-1);
          if (!w) throw new Error('no game is open');
          const own = (w.own ??= w.postMessage);
          w.postMessage = (m: Message<WorkerMessages>, ...t: unknown[]) => {
            if (m?.type === 'key') test.keys.push((m.down ? '' : '-') + m.code);
            Reflect.apply(own, w, [m, ...t]);
          };
          test.pad.axes[2] = x;
          test.pad.axes[3] = y;
        },
        { x, y },
      );
      await seen(60);
      await p.evaluate(() => {
        test.pad.axes[2] = test.pad.axes[3] = 0;
      });
      await seen(60);
      return p.evaluate(() => test.keys.join());
    };
    ok('the right stick is the digits', (await keysOf(0, -1)) === '50,-50' && (await keysOf(1, 0)) === '54,-54');
    ok(
      'and between two the one in the corner alone',
      (await keysOf(0.7, -0.7)) === '51,-51' && (await keysOf(-0.7, 0.7)) === '55,-55',
    );
    await p.evaluate(() => {
      playPads(() => []);
      dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: test.pad }));
    });
    ok('gone, it leaves no marks', await p.evaluate(() => !document.querySelector('.pm')));
    await p.left();
    await p.waitForTimeout(1200);
    ok('left, nothing keeps the display on', await soon(async () => (await p.evaluate(() => test.lit)) === 0));
  }),
  ...(
    [
      ['by controller alone', WIDE],
      ['by controller on a phone', PHONE],
      ['by controller on its side', { ...PHONE, viewport: { width: 844, height: 390 } }],
    ] as const
  ).map(([name, how]) =>
    part(name, how, async (p, ok, c) => {
      await c.addInitScript(() => {
        const pad = newPad('Xbox');
        globalThis.hold = (i, on) => {
          pad.buttons[i] = { pressed: on, value: +on };
        };
        globalThis.stick = (x) => {
          pad.axes[2] = x;
        };
        globalThis.reads = 0;
        playPads(() => {
          reads++;
          return [pad];
        });
      });
      const UP = 12;
      const DOWN = 13;
      const RIGHT = 15;
      const A = 0;
      const B = 1;
      const X = 2;
      const Y = 3;
      const R1 = 5;
      const START = 9;
      // Pressed and let go in one go, as soon as the page has looked: a direction held for longer counts as pressed again.
      const press = async (...all: number[]) => {
        for (const i of all)
          await p.evaluate(async (i) => {
            for (const on of [true, false]) {
              hold(i, on);
              const had = reads;
              do await new Promise(requestAnimationFrame);
              while (reads === had);
            }
          }, i);
      };
      const on = () =>
        p.evaluate(() => {
          const e = focused();
          return e.matches(':focus-visible')
            ? (e.dataset.f ?? e.dataset.k ?? e.id + e.className)
            : 'not shown: ' + e.outerHTML.slice(0, 60);
        });
      const is = (f: string) =>
        p.until((f) => {
          const e = focused();
          return [e.dataset.f, e.dataset.k, e.id].includes(f);
        }, f);
      // Goes from each control in all four directions, and says which ones nothing leads to.
      const lost = (scope: string) =>
        p.evaluate(async (scope) => {
          const { steer, reach } = await import('/raw/src/player/interface/focus-navigation.ts');
          const at = el(scope);
          const was = focused();
          const all = reach(at);
          const first = all[0];
          if (!first) throw new Error(`nothing to reach in ${scope}`);
          const seen = new Set([first]);
          for (const e of seen)
            for (const d of ['up', 'down', 'left', 'right'] as const) {
              if (
                (d === 'left' || d === 'right') &&
                e.matches('select, [role=tab], input[type=range], input[type=number]')
              )
                continue;
              e.focus();
              steer(at, d);
              seen.add(focused());
            }
          was.focus({ focusVisible: true });
          return all.filter((e) => !seen.has(e)).map((e) => e.dataset.f ?? e.textContent.trim().slice(0, 30));
        }, scope);
      const whole = async (where: string, scope: string) => {
        const no = await lost(scope);
        ok(`every control ${where} can be reached` + (no.length ? ': not ' + no.join(', ') : ''), !no.length);
      };
      await p.goto(site + '/play/?live=0');
      await p.waitForSelector('html.ready #go');
      await p.waitForTimeout(400);
      // After a press of the mouse a browser marks no focus that comes by other means.
      await p.mouse.click(5, how.viewport.height - 5);
      await press(UP);
      await p.until(() => /maker/.test(focused().id + focused().className));
      const first = await on();
      ok(`up from the shelf is the maker (${first})`, /maker/.test(first));
      await press(UP);
      const nav = await on();
      ok(`then the bar at the top (${nav})`, !/^not shown|maker|go/.test(nav));
      await p.shot('bar');
      if (await p.isVisible('.top .add')) {
        for (let i = 0; i < 9 && !/add/.test(await on()); i++) await press(RIGHT);
        ok('and along it', /add/.test(await on()));
        await press(A);
      } else {
        await press(X);
        await p.waitForSelector('#drawer[open]');
        for (let i = 0; i < 20 && !/Add games/.test(await p.evaluate(() => focused().textContent)); i++)
          await press(DOWN);
        await press(A);
      }
      ok('Add games opens', await p.until(() => el('#drawer', HTMLDialogElement).open));
      await whole('in it', '#drawer');
      await press(B);
      await p.until(() => !el('#drawer', HTMLDialogElement).open);
      await press(DOWN);
      await press(DOWN);
      ok('down leads back to the shelf', await is('go'));
      await press(X);
      await p.waitForSelector('#drawer[open]');
      await whole('of the settings', '#drawer');
      await press(DOWN);
      ok('and what has the focus is marked', !/^not/.test(await on()));
      await p.shot('drawer');
      await press(B);
      await p.until(() => !el('#drawer', HTMLDialogElement).open);
      await press(Y);
      await p.waitForSelector('#find[open]');
      ok('the search has letters', await is('t'));
      await press(A, UP, A, X, Y);
      ok('which write', (await p.inputValue('#q')) === 't ');
      await p.shot('search');
      await p.waitForSelector('#hits li:nth-child(20)');
      const typing = () => p.evaluate(() => el('#find').classList.contains('typing'));
      for (let i = 0; i < 6 && (await typing()); i++) await press(DOWN);
      let behind = 0;
      for (const [way, times] of [
        [DOWN, 12],
        [UP, 9],
      ] as const)
        for (let i = 0; i < times; i++) {
          await press(way);
          behind += +!(await p.chosen());
        }
      ok(`what is chosen there stays in sight (${behind} times out of it)`, !behind && !(await typing()));
      for (let i = 0; i < 20 && !(await typing()); i++) await press(UP);
      ok(
        'up from the first are the letters again',
        (await typing()) && (await p.evaluate(() => el('#find').scrollTop === 0)),
      );
      await press(DOWN, DOWN, DOWN, DOWN, DOWN);
      await p.waitForTimeout(100);
      const second = await p.evaluate(() =>
        els('#hits [aria-selected]').findIndex((e) => e.getAttribute('aria-selected') === 'true'),
      );
      ok(`down from them are the games found (${second})`, second > 0);
      await press(B);
      await p.until(() => !el('#find', HTMLDialogElement).open);
      await press(A);
      ok('A plays', await p.playing());
      await p.waitForTimeout(300);
      await p.mouse.click(5, 200);
      await press(START);
      await p.waitForSelector('#panel:not([hidden])');
      await p.waitForTimeout(400);
      ok('Menu opens the settings at the game', (await is('tabGame')) && (await on()) === 'tabGame');
      ok(
        'Picture stands between Controls and Sound',
        (await p.evaluate(() =>
          els('#panel [role=tab]')
            .map((e) => e.textContent)
            .join(),
        )) === 'Game,Saves,Controls,Picture,Sound',
      );
      for (const t of ['Game', 'Saves', 'Controls', 'Picture', 'Sound']) {
        ok(`${t} has the focus`, await is('tab' + t));
        await whole('of ' + t, '#panel');
        if (t === 'Picture') {
          const at = () => p.getAttribute('#play .divider', 'aria-valuenow');
          const was = Number(await at());
          await p.evaluate(() => stick(-1));
          await p.waitForTimeout(700);
          await p.evaluate(() => stick(0));
          ok(`the right stick moves the line (${was} to ${await at()})`, Number(await at()) < was);
        }
        await p.shot(t);
        if (t !== 'Sound') await press(R1);
      }
      await press(UP);
      ok('up from the tabs is the bar of the game', await p.evaluate(() => !!focused().closest('.bar')));
      await press(DOWN);
      ok('and down leads back', await is('tabSound'));
      await press(R1);
      await is('tabGame');
      for (let i = 0; i < 30 && (await on()) !== 'over'; i++) await press(DOWN);
      await press(RIGHT); // beside Start over
      ok('Leave game is there', (await on()) === 'leave');
      await p.shot('leave');
      await press(A);
      ok(
        'and leads to the library',
        await p.until(() => !document.querySelector('#play.shown') && el('#go').checkVisibility()),
      );
      await p.waitForTimeout(700);
      // A game that asks for a name.
      await p.setInputFiles('#files', forms);
      await p.waitForSelector('#ask[open]');
      await press(RIGHT, A);
      await p.waitForSelector('#ask .fit-size', { timeout: WAIT + 5000 });
      await whole('of the question for the size', '#ask');
      await press(RIGHT, A);
      await p.waitForSelector('#ask', { state: 'hidden' });
      await p.until(atOwn);
      await press(A);
      await p.playing();
      await p.waitForSelector('.ps .ps-row');
      await press(DOWN, A);
      await p.waitForSelector('.ps[data-kind=form]');
      const name = () => p.inputValue('.ps-item.on input');
      await press(A);
      ok('A in a text of the game shows letters', (await p.isVisible('.ps .typer')) && (await is('t')));
      await press(A);
      await p.until(
        () =>
          el('.ps-item.on input', HTMLInputElement).value === 'T' && el('.ps .typer [data-k=t]').textContent === 't',
      );
      await press(RIGHT, A);
      await p.until(() => el('.ps-item.on input', HTMLInputElement).value.length === 2);
      ok(`a capital and then a small one (${await name()})`, (await name()) === 'Ty');
      await p.shot('name');
      await press(X);
      ok('X takes one away', await p.until(() => el('.ps-item.on input', HTMLInputElement).value === 'T'));
      await press(B);
      ok(
        'B puts the letters away, and the game is where it was',
        !(await p.locator('.ps .typer').count()) &&
          (await p.isVisible('.ps[data-kind=form]')) &&
          (await name()) === 'T',
      );
      await press(DOWN);
      await p.until(
        () => els('.ps-item.on input', HTMLInputElement)[0]?.value === '' && focused().closest('.ps-item.on'),
      );
      await press(A);
      ok(
        'a number has digits alone',
        await p.until(() => document.querySelector('.ps .typer.number')?.checkVisibility()),
      );
      await press(A);
      ok('which are written', await p.until(() => els('.ps-item.on input', HTMLInputElement)[0]?.value === '5'));
      await press(B, B);
      ok('and B goes back in the game', await p.until(() => el('.ps').dataset.kind === 'list'));
    }),
  ),
];
