import { PHONE } from '../browsers.ts';
import { watchGameWorkers } from '../game-workers.ts';
import { part } from '../runner.ts';

const nothingIsWiderThanThePage = () => document.documentElement.scrollWidth <= innerWidth;

export const phoneParts = [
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
