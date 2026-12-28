import { PHONE } from '../browsers.ts';
import { watchGameWorkers } from '../game-workers.ts';
import { part } from '../runner.ts';
import { RED_ROUTE_JAR } from '../test-files.ts';

const nothingIsWiderThanThePage = () => document.documentElement.scrollWidth <= innerWidth;

const NARROW_PHONE = { ...PHONE, viewport: { width: 360, height: 780 } };

const barPartsAreApart = () => {
  const boxes = ['.brand', '.word.filter', '.way', '.actions'].map((name) => el(name).getBoundingClientRect());
  return boxes.every(({ left }, i) => left >= (boxes[i - 1]?.right ?? 0) - 0.5);
};

export const phoneParts = [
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
