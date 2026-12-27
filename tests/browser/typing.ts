import type { WorkerAnswer, Message, PageMessages } from '../../web/src/emulator/messages.ts';
import { must } from '../../tools/lib/args.ts';
import type { Pad } from './page-helpers.ts';
import { part, PHONE, WIDE, named, site, soon } from './visitor.ts';

declare global {
  /** The controller, those the page is told of, the worker of the game and what the game wrote in its log. */
  var letters: { pad: Pad; pads: Pad[]; worker?: Worker; log: string };
}

export const typing = (
  [
    ['typing', WIDE],
    ['typing on a phone', PHONE],
    ['typing by controller', WIDE],
    ['typing in Safari', { ...WIDE, apple: true }],
  ] as const
).map(([name, how]) =>
  part(name, how, async (p, ok, c) => {
    // A game that draws its own name entry (tests/games/Letters.java) and says each name in its log.
    await c.addInitScript(() => {
      globalThis.letters = { pad: newPad('Xbox'), pads: [], log: '' };
      playPads(() => letters.pads);
      const W = Worker;
      globalThis.Worker = class extends W {
        constructor(...a: ConstructorParameters<typeof Worker>) {
          super(...a);
          if (/\/player-worker/.test(String(a[0]))) {
            letters.worker = this;
            this.addEventListener('message', ({ data }: MessageEvent<Message<PageMessages> | WorkerAnswer>) => {
              if (data.type === 'answer' && data.to === 'log' && data.id === -7) letters.log += data.value ?? '';
            });
          }
        }
      };
      setInterval(() => letters.worker?.postMessage({ type: 'log', id: -7 }), 100);
    });
    const phone = how === PHONE;
    const pads = /controller/.test(name);
    const last = () =>
      letters.log
        .split('\n')
        .filter((l) => /^(name|done)/.test(l))
        .at(-1);
    const says = (what: string, want: string) =>
      p
        .until(
          (w) =>
            letters.log
              .split('\n')
              .filter((l) => /^(name|done)/.test(l))
              .at(-1)
              ?.trimEnd() === w,
          want,
        )
        .then(async (v) => ok(what + (v ? '' : `: ${await p.evaluate(last)}`), v));
    const mode = (on: boolean) => p.until((on) => el('#type').getAttribute('aria-pressed') === on, String(on));
    const away = () => p.evaluate(() => el('.bar').classList.contains('away'));
    const digit = async (k: number) => {
      const box = await p.locator(`.digits [data-key="${k}"]`).boundingBox();
      if (phone) {
        const b = must(box, `the key ${k}`);
        await p.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
      } else await p.keyboard.press(String(k));
    };
    await p.goto(site + '/play/?live=0');
    await p.waitForSelector('html.ready #go');
    await p.setInputFiles('#files', named);
    await p.yes();
    await p.sized();
    if (!(await p.isVisible('#play.shown'))) await p.click('#go');
    ok('the game plays', await p.playing());
    ok('it has a button for letters, not pressed', (await p.until(() => !el('#type').hidden)) && (await mode(false)));
    await p.waitForTimeout(1200);
    await digit(1);
    if (phone) {
      ok(
        'the button asks for a tap',
        (await p.until(() => el('#type').classList.contains('asks'))) && (await mode(false)),
      );
      await p.shot('asks');
      await p.tap('#type');
      ok(
        "which opens the phone's keyboard",
        (await mode(true)) && (await p.until(() => focused().matches('.type-field'))),
      );
      await p.waitForTimeout(300);
      ok('and keeps it open', await soon(async () => await p.evaluate(() => focused().matches('.type-field'))));
      await p.keyboard.insertText('Ella');
      await says('a word goes into the game', 'name ELLA');
      await p.evaluate(() => {
        const f = el('.type-field', HTMLInputElement);
        f.value = 'Emma';
        f.dispatchEvent(new Event('input'));
      });
      await says('and one the keyboard puts in its place', 'name EMMA');
      await p.shot('typed');
      await p.keyboard.press('Enter');
      await says('Enter is the end of it', 'done EMMA');
    } else if (pads) {
      ok('letters come by themselves', await mode(true));
      await p.evaluate(() => {
        letters.pads = [letters.pad];
        dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: letters.pad }));
      });
      const press = async (i: number) => {
        for (const on of [true, false]) {
          await p.evaluate(
            async ({ i, on }) => {
              letters.pad.buttons[i] = { pressed: on, value: +on };
              await new Promise((go) => setTimeout(go, 60));
              for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
            },
            { i, on },
          );
        }
      };
      await press(13);
      ok(
        "for a controller they stand in the keypad's place",
        await p.until(
          () => focused().closest('.typer.spell') && getComputedStyle(el('#keypad')).visibility === 'hidden',
        ),
      );
      await press(0);
      await press(15);
      await press(0);
      await says('A writes the letter', 'name TY');
      await press(2);
      await says('X takes it away', 'name T');
      await p.shot('letters');
      await press(1);
      ok('B puts them away', (await mode(false)) && !(await p.locator('.typer.spell').count()));
      await press(0);
      await says("and A is the game's again", 'done T');
    } else {
      ok('letters come by themselves', await mode(true));
      await p.mouse.move(700, 450);
      await p.keyboard.type('Rosy');
      await says('what is typed goes into the game', 'name ROSY');
      await p.keyboard.press('Backspace');
      await p.keyboard.type('a');
      await says('Backspace erases', 'name ROSA');
      await p.waitForTimeout(3000);
      ok('the bar stays as long as keys are letters', !(await away()));
      await p.shot('typed');
      await p.click('#type');
      ok('its button ends it', await mode(false));
      await p.mouse.move(700, 450);
      ok('and then the bar goes', await p.until(() => el('.bar').classList.contains('away')));
      await p.keyboard.press('2');
      await says("keys are the game's again", 'name ROSAA');
      await p.bar('#type');
      ok('and starts it again', await mode(true));
      await p.waitForTimeout(100);
      await p.keyboard.press('Enter');
      await says('Enter is the end of the name', 'done ROSAA');
      ok("after which keys are the game's by themselves", await mode(false));
    }
  }),
);
