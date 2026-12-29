import type { Message, PageMessages } from '../../../web/src/emulator/messages.ts';
import { WIDE } from '../browsers.ts';
import { BUTTON, FakeController } from '../fake-controller.ts';
import { watchGameWorkers } from '../game-workers.ts';
import { part } from '../runner.ts';
import type { Visitor } from '../visitor.ts';

declare global {
  var wakeLocks: number;
}

const LONG_ENOUGH_TO_REPEAT_MS = 900;
const TIME_FOR_THE_RUNNER_MS = 600;
const { A, B, R1, MENU, DOWN, LEFT, HOME } = BUTTON;

const countWakeLocks = () => {
  globalThis.wakeLocks = 0;
  const request = async () => {
    wakeLocks++;
    const lock = Object.assign(new EventTarget(), {
      async release(): Promise<void> {
        wakeLocks--;
        lock.dispatchEvent(new Event('release'));
      },
    });
    return lock;
  };
  Object.defineProperty(navigator, 'wakeLock', { value: { request } });
};

const gameSays = (visitor: Visitor, message: Message<PageMessages>) =>
  visitor.evaluate((data) => {
    const worker = gameWorkers.at(-1)?.worker;
    if (!worker?.onmessage) throw new Error('no game listens');
    worker.onmessage(new MessageEvent('message', { data }));
  }, message);

const dotsKeepOffTheNames = () => {
  const canvas = el('.bar-in > canvas', HTMLCanvasElement);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('the map has no context');
  const bar = canvas.getBoundingClientRect();
  const isEmptyUnder = (element: Element) => {
    const { left, width } = element.getBoundingClientRect();
    const { data } = context.getImageData(left - bar.left, 0, width, canvas.height);
    return data.every((value) => value === 0);
  };
  const isDrawn = context.getImageData(0, 0, canvas.width, canvas.height).data.some((value) => value > 0);
  return isDrawn && [...document.querySelectorAll('.top nav .word, .top .actions')].every(isEmptyUnder);
};

export const controllerParts = [
  part('controller joins', WIDE, async (visitor, check, context) => {
    const controller = await FakeController.bring(visitor, context, { isPluggedIn: false });
    await visitor.openLibrary();
    check('the dots in the bar keep off the names', await visitor.until(dotsKeepOffTheNames));
    await controller.plugIn();
    await visitor.waitForSelector('.has-pad .search .pms:not(:empty)');
    await visitor.waitForTimeout(TIME_FOR_THE_RUNNER_MS);
    check('also when a controller joins and its signs need room', await visitor.until(dotsKeepOffTheNames));
    await visitor.saveShot('joined');
    await controller.unplug();
    await visitor.until(() => !document.documentElement.classList.contains('has-pad'));
    await visitor.waitForTimeout(TIME_FOR_THE_RUNNER_MS);
    check('and when it is gone again', await visitor.until(dotsKeepOffTheNames));
  }),
  part('controller', WIDE, async (visitor, check, context) => {
    await watchGameWorkers(context);
    await context.addInitScript(countWakeLocks);
    const controller = await FakeController.bring(visitor, context);
    const displayStaysOn = (isOn: boolean) => visitor.until((locks) => wakeLocks === locks, Number(isOn));
    const settingsAreOpen = (isOpen: boolean) => visitor.until((isOpen) => el('#panel').hidden !== isOpen, isOpen);

    await visitor.openGame('zuma');
    check('the display stays on while a game plays', await displayStaysOn(true));
    await controller.press(A);
    await gameSays(visitor, { type: 'vibrate', ms: 90 });
    check('the controller rumbles when the game vibrates', await visitor.until(() => rumbledMs === 90));
    await gameSays(visitor, { type: 'openUrl', url: 'https://example.com/more' });
    check(
      'an address the game asks for is named, not opened and no link',
      (await visitor.until(() => el('.sill-mark').textContent.includes('example.com'))) &&
        !(await visitor.locator('a[href*=example]').count()) &&
        context.pages().length === 1,
    );
    await controller.press(HOME);
    check(
      'the middle button opens the settings, and the display may go off',
      (await settingsAreOpen(true)) && (await displayStaysOn(false)),
    );
    check(
      'the buttons of the controller are drawn on what they work',
      await visitor.evaluate(
        () =>
          ['.word.search', '#go', '.digits [data-key="5"]', '.ring .ok', '.sill [data-key=softl]', '.tools'].every(
            (place) => document.querySelector(`${place} .pm`),
          ) && el('.digits [data-key="2"] .pm').textContent === 'R',
      ),
    );

    const focusedPlace = () =>
      visitor.evaluate(() =>
        els('#panel :is(button, input, select, summary)')
          .filter((control) => control.checkVisibility())
          .indexOf(focused()),
      );
    const start = await focusedPlace();
    await controller.hold(DOWN, LONG_ENOUGH_TO_REPEAT_MS);
    const end = await focusedPlace();
    check(`a direction that is held goes on (from ${start} to ${end})`, end - start > 2);

    await controller.press(R1, R1, R1, R1);
    await visitor.focus('#panel input[type=range]');
    const volume = Number(await visitor.inputValue('#panel input[type=range]'));
    await controller.press(LEFT);
    check(
      'left and right move a slider',
      await visitor.until(
        (before) =>
          focused().dataset.f === 'volume' && Number(el('#panel input[type=range]', HTMLInputElement).value) < before,
        volume,
      ),
    );
    await controller.press(MENU);
    check('Menu closes the settings', await settingsAreOpen(false));
    await controller.press(MENU);
    check('and opens them', await settingsAreOpen(true));
    await controller.press(B);
    check('B leads back to the game', (await settingsAreOpen(false)) && (await displayStaysOn(true)));

    const keysOfStick = async (x: number, y: number) => {
      await visitor.evaluate(() => {
        for (const worker of gameWorkers) worker.keys = [];
      });
      await controller.pushRightStick(x, y);
      await visitor.until(() => gameWorkers.at(-1)?.keys.at(-1)?.startsWith('-'));
      return visitor.evaluate(() => gameWorkers.at(-1)?.keys.join());
    };
    check(
      'the right stick presses the digits around the 5',
      (await keysOfStick(0, -1)) === '50,-50' && (await keysOfStick(1, 0)) === '54,-54',
    );
    check(
      'and between two of them only the one in the corner',
      (await keysOfStick(0.7, -0.7)) === '51,-51' && (await keysOfStick(-0.7, 0.7)) === '55,-55',
    );
    await controller.unplug();
    check('unplugged, it leaves no drawings', await visitor.until(() => !document.querySelector('.pm')));
    await visitor.leaveGame();
    check('once the game is left, the display may go off', await displayStaysOn(false));
  }),
];
