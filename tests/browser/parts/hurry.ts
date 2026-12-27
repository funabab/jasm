import { WIDE } from '../browsers.ts';
import { watchGameWorkers } from '../game-workers.ts';
import { part } from '../runner.ts';
import { redRoute } from '../test-files.ts';

const TIME_FOR_A_LATE_START_MS = 1500;

export const hurryParts = [
  part('in a hurry', WIDE, async (visitor, check, context) => {
    const { archive } = visitor;
    await watchGameWorkers(context);
    archive.gameWithAnotherFile = 'bounce-tales';
    const sizesOfRunningGames = () =>
      visitor.evaluate(() =>
        gameWorkers.filter((worker) => !worker.hasEnded && worker.jarBytes).map((worker) => worker.jarBytes),
      );
    const theyWouldHaveStartedByNow = () => visitor.waitForTimeout(TIME_FOR_A_LATE_START_MS);

    let releaseFile = archive.holdAnswers();
    await visitor.visit('/play/zuma/?live=0');
    await visitor.waitForSelector('#play.shown');
    await visitor.clickInBar('#leave');
    releaseFile();
    await visitor.gameIsGone();
    await theyWouldHaveStartedByNow();
    check('a game that is left just as its file comes does not start any more', !(await sizesOfRunningGames()).length);

    await visitor.findGame('bounce tales', /Bounce Tales/);
    releaseFile = archive.holdAnswers();
    await visitor.click('#go');
    await visitor.waitForSelector('#play.shown');
    await visitor.leaveGame();
    archive.answerAgain();
    await visitor.findGame('zuma', /Zuma/);
    await visitor.click('#go');
    check('while a game that was left is still on its way, another plays', await visitor.gameStarts());
    releaseFile();
    await visitor.openSettings('Game');
    await visitor.click('[data-f=over]');
    await visitor.confirm();
    await theyWouldHaveStartedByNow();
    check(
      'starting over runs the file of this game, not the one that came late',
      (await sizesOfRunningGames()).join() === String(redRoute.length),
    );

    await visitor.evaluate(() => {
      const [first, second, third] = els('#panel [data-f^=maker]');
      for (const button of [second, third, first]) button?.click();
    });
    await visitor.until(() => gameWorkers.at(-1)?.openedAt);
    await theyWouldHaveStartedByNow();
    const running = await sizesOfRunningGames();
    check(
      `settings that are changed quickly leave one game running, not ${running.length - 1} more`,
      running.length === 1,
    );
  }),
];
