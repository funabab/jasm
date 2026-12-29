import { PHONE } from '../browsers.ts';
import { watchGameWorkers } from '../game-workers.ts';
import type { Check } from '../../lib/checklist.ts';
import { part } from '../runner.ts';
import { RED_ROUTE_JAR } from '../test-files.ts';
import type { Visitor } from '../visitor.ts';

const nothingIsWiderThanThePage = () => document.documentElement.scrollWidth <= innerWidth;

const NARROW_PHONE = { ...PHONE, viewport: { width: 360, height: 780 } };

const barPartsAreApart = () => {
  const boxes = ['.brand', '.word.filter', '.way', '.actions'].map((name) => el(name).getBoundingClientRect());
  return boxes.every(({ left }, i) => left >= (boxes[i - 1]?.right ?? 0) - 0.5);
};

const PHONE_WIDTHS = [320, 360, 390];
const LONG_NAME = 'Prince of Persia: Warrior Within';

const gameSectionIsInTheMiddle = (name: string) => {
  const line = el('.now-name');
  if (line.textContent !== name) line.textContent = name;
  const middleOf = (selector: string) => {
    const { left, right } = el(selector).getBoundingClientRect();
    return (left + right) / 2;
  };
  const keys = [...document.querySelectorAll('#play .keys .key')].map((key) => key.getBoundingClientRect());
  return (
    ['#play h2', '#play .screen', '#play .now'].every(
      (selector) => Math.abs(middleOf(selector) - innerWidth / 2) < 1,
    ) &&
    keys.every(({ left, right }) => left >= 0 && right <= innerWidth) &&
    line.getBoundingClientRect().width <= innerWidth
  );
};

const drawingsStandInTheMiddle = () => {
  const drawings = [...document.querySelectorAll('.board .drawn canvas')];
  return (
    drawings.length > 5 &&
    drawings.every((drawing) => {
      const own = drawing.getBoundingClientRect();
      const cell = drawing.closest('article')?.getBoundingClientRect();
      if (!cell) return false;
      const roomLeft = own.left - cell.left;
      const roomRight = cell.right - own.right;
      return roomLeft >= 0 && roomRight >= 0 && Math.abs(roomLeft - roomRight) < 1;
    })
  );
};

const rideStartsBelowTheLink = (name: string) => {
  const link = el('.passing');
  if (link.hidden) return false;
  const shownName = link.textContent;
  link.textContent = name;
  const linkBottom = link.getBoundingClientRect().bottom;
  link.textContent = shownName;
  const picture = el('.ride canvas', HTMLCanvasElement);
  const dots = picture.getContext('2d')?.getImageData(0, 0, picture.width, picture.height).data;
  if (!dots) return false;
  const firstDrawnDot = dots.findIndex((value, i) => value !== dots[i % 4]);
  const { top, height } = picture.getBoundingClientRect();
  const firstDrawnRow = Math.floor(firstDrawnDot / 4 / picture.width);
  return firstDrawnDot >= 0 && top + (firstDrawnRow * height) / picture.height >= linkBottom;
};

const checkLandingFits = async (visitor: Visitor, check: Check): Promise<void> => {
  await visitor.visit('');
  for (const width of PHONE_WIDTHS) {
    await visitor.setViewportSize({ width, height: 780 });
    await visitor.evaluate(() => el('#play').scrollIntoView({ behavior: 'instant' }));
    check(
      `the game, its name and its keys stand in the middle at ${width} px`,
      await visitor.until(gameSectionIsInTheMiddle, LONG_NAME),
    );
    await visitor.saveShot(`game-${width}`);
    await visitor.evaluate(() => el('.board').scrollIntoView({ behavior: 'instant' }));
    check(`every drawing stands whole in the middle at ${width} px`, await visitor.until(drawingsStandInTheMiddle));
    await visitor.saveShot(`drawings-${width}`);
    await visitor.evaluate(() => el('.end').scrollIntoView({ behavior: 'instant' }));
    check(
      `the bus window starts below the link to a game at ${width} px`,
      await visitor.until(rideStartsBelowTheLink, `Play ${LONG_NAME}`),
    );
    await visitor.saveShot(`ending-${width}`);
  }
};

export const phoneParts = [
  part('landing on narrow phones', { ...NARROW_PHONE, serviceWorkers: 'block' }, checkLandingFits),
  part(
    'landing on narrow phones in Safari',
    { ...NARROW_PHONE, usesSafari: true, serviceWorkers: 'block' },
    checkLandingFits,
  ),
  part('narrow phone', NARROW_PHONE, async (visitor, check) => {
    await visitor.openLibrary();
    await visitor.addFile(RED_ROUTE_JAR);
    await visitor.confirm();
    await visitor.confirmScreenSize();
    await visitor.waitForSelector('.word.filter');
    check('the name of the shown folder covers nothing in the bar', await visitor.until(barPartsAreApart));
    await visitor.saveShot('folder');
  }),
  part('phone', PHONE, async (visitor, check, context) => {
    await watchGameWorkers(context);
    await visitor.openLibrary({ hasLivePreviews: true });
    await visitor.until(() => document.querySelector('.board.focus.live'));
    await visitor.tap('#go');
    check(
      'a tap on Play starts the game from its beginning',
      (await visitor.gameStarts()) &&
        (await visitor.evaluate(() => gameWorkers.at(-1)?.startsFrom)) === 'its beginning',
    );
    await visitor.saveShot('game');
    check(
      'the picture is as wide as the phone',
      await visitor.until(() => el('.glass').getBoundingClientRect().width / innerWidth > 0.94),
    );
    await visitor.tap('#tune');
    await visitor.saveShot('settings');
    await visitor.tap('text=Controls');
    await visitor.tap('[data-f=keyboardfire]');
    check(
      'a dialog fits on the display',
      await visitor.until(() => {
        const { left, right, bottom, width } = el('#ask').getBoundingClientRect();
        return width > 0 && left >= 0 && right <= innerWidth && bottom <= innerHeight;
      }),
    );
    await visitor.saveShot('dialog');
    await visitor.tap('#ask >> text=Cancel');
    await visitor.tap('#tune');
    await visitor.tap('#leave');
    await visitor.gameIsGone();
    await visitor.saveShot('shelf');
    check('the library is not wider than the display', await visitor.evaluate(nothingIsWiderThanThePage));
    await visitor.visit('');
    await visitor.saveShot('landing');
    check('nor is the landing page', await visitor.evaluate(nothingIsWiderThanThePage));
  }),
];
