import { WIDE } from '../browsers.ts';
import { watchGameWorkers } from '../game-workers.ts';
import { part } from '../runner.ts';

export const libraryParts = [
  part('library', WIDE, async (visitor, check, context) => {
    await watchGameWorkers(context);
    const lastStart = () => visitor.evaluate(() => gameWorkers.at(-1)?.startsFrom);
    const chosenTitle = () => visitor.textOf('#name');

    await visitor.openLibrary({ hasLivePreviews: true });
    const previewPlays = await visitor.until(() => document.querySelector('.board.focus.live'));
    check(
      'the game in the middle plays by itself, past its menus',
      previewPlays && (await lastStart()) === 'a recorded opening',
    );
    await visitor.saveShot('shelf');
    const title = await chosenTitle();

    await visitor.click('#go');
    check('Play starts it from its beginning', (await visitor.gameStarts()) && (await lastStart()) === 'its beginning');
    const address = visitor.path();
    check(`the game has a short address (${address})`, /^\/play\/[a-z0-9-]+\/$/.test(address));
    await visitor.saveShot('game');
    await visitor.keyboard.press('Escape');
    check('Escape opens the settings', await visitor.settingsAreOpen());
    await visitor.keyboard.press('Escape');

    await visitor.leaveGame();
    check(
      'leaving a game leads back to its place in the library',
      visitor.path() === '/play/' && (await chosenTitle()) === title && (await visitor.isVisible('#go')),
    );
    await visitor.goForward();
    check(
      "the browser's Forward opens the game again, where it was left",
      (await visitor.gameStarts()) && visitor.path() === address && (await lastStart()) === 'where it was left',
    );
    await visitor.goBack();
    check(
      "the browser's Back leaves it",
      (await visitor.until(() => el('#play').hidden && el('#go').checkVisibility())) && visitor.path() === '/play/',
    );

    await visitor.keyboard.press('ArrowRight');
    check(
      'an arrow key moves along the shelf',
      await visitor.until((title) => !['', title].includes(el('#name').textContent.trim()), title),
    );
    await visitor.keyboard.type('zuma');
    await visitor.until(() => /^Zuma/.test(document.querySelector('#hits li')?.textContent ?? ''));
    await visitor.keyboard.press('Enter');
    check('typing searches', await visitor.until(() => el('#name').textContent.trim() === 'Zuma'));

    await visitor.click('.menu');
    check(
      'the settings tell how much is kept',
      await visitor.until(() => /games? takes? /.test(el('#drawer').textContent)),
    );
    await visitor.click('text=500 MB');
    await visitor.saveShot('settings');
    check(
      'they change the limit',
      await visitor.until(async () => {
        const { cacheLimitMb } = await import('/raw/src/emulator/games/download-cache.ts');
        return (await cacheLimitMb()) === 500;
      }),
    );
    await visitor.click('text=Remove downloaded games');
    await visitor.confirm();
    check('they remove downloaded games', await visitor.until(() => /None yet/.test(el('#drawer').textContent)));
  }),
];
