import { must } from '../../../tools/lib/args.ts';
import { PHONE } from '../browsers.ts';
import { watchGameWorkers } from '../game-workers.ts';
import { part } from '../runner.ts';
import { PHONE_SCREENS_JAR } from '../test-files.ts';
import type { Visitor } from '../visitor.ts';

type Point = readonly [x: number, y: number];

const CONTROLS_ON_LEFT = ['.ring', '[data-key=softl]', '[data-key=softr]'];
const TOOLS = ['#leave', '#pause', '#keep', '#loud', '#tune', '#full'];
const TOP_LEFT_OF_WHAT_IS_SEEN: Point = [216, 32];

const boxOf = (visitor: Visitor, selector: string) =>
  visitor.evaluate((selector) => {
    const { left, top, right, bottom, width, height } = el(selector).getBoundingClientRect();
    return { left, top, right, bottom, width, height };
  }, selector);

async function keysSentBy(visitor: Visitor, act: () => Promise<unknown>): Promise<string> {
  await visitor.evaluate(() => {
    for (const worker of gameWorkers) worker.keys = [];
  });
  await act();
  await visitor.until(() => gameWorkers.at(-1)?.keys.at(-1)?.startsWith('-') && gameWorkers.at(-1)?.keys.length === 2);
  return visitor.evaluate(() => gameWorkers.at(-1)?.keys[0] ?? 'none');
}

async function keysSentForAll(visitor: Visitor, keys: string[]): Promise<string> {
  const sent: string[] = [];
  for (const key of keys) sent.push(await keysSentBy(visitor, () => visitor.keyboard.press(key, { delay: 60 })));
  return sent.join(' ');
}

async function touchLandsAt(visitor: Visitor, [x, y]: Point, [expectedX, expectedY]: Point): Promise<boolean> {
  await visitor.evaluate(() => {
    for (const worker of gameWorkers) worker.touches = [];
  });
  await visitor.mouse.click(x, y);
  await visitor.until(() => gameWorkers.at(-1)?.touches.length);
  const [, gameX, gameY] = must(await visitor.evaluate(() => gameWorkers.at(-1)?.touches[0]), 'the touch');
  return Math.hypot(gameX - expectedX, gameY - expectedY) < 4;
}

const pictureIsUpright = (visitor: Visitor) =>
  visitor.until(() => el('.glass').offsetWidth < el('.glass').offsetHeight);

async function openSettings(visitor: Visitor): Promise<void> {
  await visitor.tap('#tune');
  await visitor.waitForSelector('#panel:not([hidden])');
}

export const sidewaysParts = [
  part('sideways', PHONE, async (visitor, check, context) => {
    await watchGameWorkers(context);
    const isAcrossTheDisplay = (isAcross: boolean) =>
      visitor.until((isAcross) => document.documentElement.classList.contains('spun') === isAcross, isAcross);

    await visitor.openGame('amazing-cowboy');
    const upright = await boxOf(visitor, '.glass');
    check(
      'a game drawn sideways is shown upright, as wide as the phone',
      Math.abs(upright.width / upright.height - 4 / 3) < 0.02 && upright.width > 370,
    );
    await visitor.saveShot('upright');
    check(
      'its arrows, digits and soft keys turn with it',
      (await keysSentForAll(visitor, ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft', '2', 'q', 'e'])) ===
        '-4 -2 -3 -1 54 -7 -6',
    );
    check(
      'a touch lands where it is seen',
      await touchLandsAt(
        visitor,
        [upright.left + upright.width * 0.1, upright.top + upright.height * 0.1],
        TOP_LEFT_OF_WHAT_IS_SEEN,
      ),
    );

    await visitor.tap('#full');
    await isAcrossTheDisplay(true);
    await visitor.until(() => el('.glass').getBoundingClientRect().height > innerWidth);
    const glass = await boxOf(visitor, '.glass');
    check('in full screen it lies across the whole display', glass.height > upright.width * 1.2);
    await visitor.saveShot('across');
    const [ring, ...rest] = await Promise.all(
      [...CONTROLS_ON_LEFT, '.digits', ...TOOLS].map((selector) => boxOf(visitor, selector)),
    );
    const arrows = must(ring, 'the arrows');
    const controls = [arrows, ...rest];
    const isBeforeGame = (box: { bottom: number }) => box.bottom <= glass.top + 1;
    const isAfterGame = (box: { top: number }) => box.top >= glass.bottom - 1;
    const isOnPage = (box: typeof glass) =>
      box.width > 20 && box.left >= -0.5 && box.top >= -0.5 && box.right <= 390.5 && box.bottom <= 844.5;
    check(
      'every key and tool is on the display and beside the game',
      controls.every((box) => isOnPage(box) && (isBeforeGame(box) || isAfterGame(box))),
    );
    check(
      'arrows and soft keys are on one side, the digits on the other',
      controls.slice(0, CONTROLS_ON_LEFT.length).every(isBeforeGame) &&
        isAfterGame(must(controls[CONTROLS_ON_LEFT.length], 'the digits')),
    );
    check(
      'a touch still lands where it is seen',
      await touchLandsAt(
        visitor,
        [glass.right - glass.width * 0.1, glass.top + glass.height * 0.1],
        TOP_LEFT_OF_WHAT_IS_SEEN,
      ),
    );
    check(
      'and so do the arrows on the screen',
      (await keysSentBy(visitor, () => visitor.touchscreen.tap(arrows.right - 14, arrows.top + arrows.height / 2))) ===
        '-4',
    );

    await openSettings(visitor);
    await visitor.locator('[data-f=over]').click();
    await visitor.waitForSelector('#ask[open]');
    check(
      'a question lies the same way, on the display',
      await visitor.until(() => {
        const { left, top, right, bottom, width, height } = el('#ask').getBoundingClientRect();
        return height > width && left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight;
      }),
    );
    await visitor.saveShot('asked');
    await visitor.click('#ask button:first-of-type');
    await visitor.locator('[data-f=turnnone]').click();
    check('turned off by hand, the picture is as the game drew it', await pictureIsUpright(visitor));
    await visitor.locator('[data-f=done]').click();
    check('with the keys of the phone', (await keysSentForAll(visitor, ['ArrowUp', 'q'])) === '-1 -6');
    await visitor.tap('#full');
    check('the button leads out of full screen', await isAcrossTheDisplay(false));
    await visitor.reload();
    await visitor.gameStarts();
    check('the choice is kept', await pictureIsUpright(visitor));

    await visitor.openLibrary();
    await visitor.addFile(PHONE_SCREENS_JAR);
    await visitor.confirm();
    await visitor.confirmScreenSize();
    await visitor.ownFileIsChosen();
    await visitor.click('#go');
    await visitor.gameStarts();
    await openSettings(visitor);
    check('a game in one language offers no choice of languages', !(await visitor.$('#panel [data-f=tongue]')));
    await visitor.locator('[data-f=turncw]').click();
    check(
      'a game from a file is turned by hand',
      await visitor.until(() => el('.glass').offsetWidth > el('.glass').offsetHeight),
    );
    await visitor.locator('[data-f=done]').click();
    check("the phone's own screens keep their keys", (await keysSentForAll(visitor, ['ArrowUp'])) === '-1');
    await visitor.saveShot('own');
  }),
];
