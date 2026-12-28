import { hasNoWorkers, JAR, open, play, reaches } from '../shopper.ts';
import type { Part } from '../shopper.ts';

export const playing: Part = {
  name: 'playing',
  async run({ visit, check, shoot }) {
    const { page, complaints } = await visit();
    await open(page, { jar: JAR });
    check('it waits for the visitor', await reaches(page, 'ready'));
    check('nothing is loaded before that', await page.evaluate(() => !document.querySelector('#first canvas')));
    await page.click('#first .jasm-cover button');
    check('a press on Play starts the game', await reaches(page, 'running'));
    check('it knows the name of the game', (await page.evaluate(() => firstPlayer.title)) === 'Red Route');
    const screen = await page.evaluate(() => firstPlayer.screen);
    check('it finds the screen the game was made for', screen?.width === 240 && screen.height === 320, screen);
    await page.keyboard.down('ArrowUp');
    check(
      'the arrows go to the game after Play',
      await page
        .isVisible('.jasm-arrows [data-key=up].jasm-down')
        .then(() => page.evaluate(() => !!document.querySelector('[data-key=up].jasm-down'))),
    );
    await page.keyboard.up('ArrowUp');
    check('and are let go', await page.evaluate(() => !document.querySelector('.jasm-down')));
    await shoot(page, 'playing');

    await page.click('[title=Pause]');
    check('Pause stops it', await reaches(page, 'paused'));
    await page.keyboard.press('KeyP');
    check('P goes on, without a click into the picture', await reaches(page, 'running'));
    await page.keyboard.press('KeyM');
    check('M mutes', await page.evaluate(() => firstPlayer.settings.muted));
    check('and the button says so', await page.isVisible('[title="Sound on"]'));

    const picture = await page.evaluate(async () => {
      const { type, size } = await firstPlayer.screenshot();
      return type === 'image/png' && size > 2000;
    });
    check('a screenshot is a PNG', picture);
    await page.evaluate(() => firstPlayer.restart());
    check('it starts again', await reaches(page, 'running'));

    await page.evaluate(() => firstPlayer.close());
    check('closing leaves nothing on the page', (await page.innerHTML('#first')) === '');
    check('no worker stays', await hasNoWorkers(page));
    check('the console stays quiet', !complaints.length, complaints);
  },
};

export const programmed: Part = {
  name: 'programmed',
  async run({ visit, check }) {
    const { page } = await visit();
    const started = await page.evaluate(async (jar) => {
      globalThis.firstPlayer = JASM.createPlayer('#first', { jar, controls: false });
      await firstPlayer.play();
      return firstPlayer.state;
    }, JAR);
    check('play() resolves once the game runs', started === 'running', started);
    check('without controls there is no toolbar', await page.isHidden('.jasm-bar'));
    const fromBytes = await page.evaluate(async (jar) => {
      const bytes = await (await fetch(jar)).arrayBuffer();
      const before = firstPlayer.gameId;
      await firstPlayer.open(bytes, { title: 'From bytes' });
      await firstPlayer.play();
      return { isSame: before === firstPlayer.gameId, title: firstPlayer.title, state: firstPlayer.state };
    }, JAR);
    check(
      'bytes play as an address does',
      fromBytes.state === 'running' && fromBytes.title === 'From bytes',
      fromBytes,
    );
    check('the same file has the same id', fromBytes.isSame);
    const raced = await page.evaluate(async (jar) => {
      const plays = [firstPlayer.restart(), firstPlayer.restart(), firstPlayer.restart()];
      await Promise.all(plays);
      await firstPlayer.open(jar);
      void firstPlayer.play();
      await firstPlayer.open(jar, { title: 'Last' });
      await firstPlayer.play();
      return `${firstPlayer.state} ${firstPlayer.title} ${document.querySelectorAll('#first canvas').length}`;
    }, JAR);
    check('the last of several starts wins', raced === 'running Last 1', raced);
    check('one game has at most two workers', page.workers().length <= 2, page.workers().length);
    const refused = await page.evaluate(() => {
      try {
        Reflect.apply(firstPlayer.hold, firstPlayer, ['jump']);
        return 'nothing';
      } catch (e) {
        return e instanceof JASM.JasmError ? e.code : String(e);
      }
    });
    check('a key that does not exist is refused', refused === 'wrong-use', refused);
  },
};

export const several: Part = {
  name: 'several',
  async run({ visit, check, shoot }) {
    const { page, complaints } = await visit();
    await play(page);
    await page.evaluate(async (jar) => {
      globalThis.secondPlayer = JASM.createPlayer('#second', { jar });
      await secondPlayer.play();
    }, JAR);
    check(
      'a second player runs beside the first',
      (await page.evaluate(() => `${firstPlayer.state} ${secondPlayer.state}`)) === 'running running',
    );
    const litKeys = () =>
      page.evaluate(() =>
        ['#first', '#second'].map((id) => document.querySelectorAll(`${id} .jasm-down`).length).join(),
      );
    await page.focus('#second .jasm-screen');
    await page.keyboard.down('Enter');
    check('keys go only to the player with the focus', (await litKeys()) === '0,1', await litKeys());
    await page.focus('#first .jasm-screen');
    check('and are let go when it loses the focus', (await litKeys()) === '0,0', await litKeys());
    await page.keyboard.up('Enter');
    await page.evaluate(() => firstPlayer.changeSettings({ volume: 0.2 }));
    check('each has its own volume', await page.evaluate(() => secondPlayer.settings.volume === 0.8));
    await shoot(page, 'several');
    await page.evaluate(() => firstPlayer.close());
    await page.waitForTimeout(300);
    check('closing one leaves the other', (await page.evaluate(() => secondPlayer.state)) === 'running');
    const pictures = await page.evaluate(async () => {
      const digest = async () => {
        const pixels = await (await secondPlayer.screenshot()).arrayBuffer();
        return new Uint8Array(pixels).reduce((sum, byte) => (sum * 31 + byte) | 0, 7);
      };
      const before = await digest();
      await new Promise((resolve) => setTimeout(resolve, 500));
      return before !== (await digest());
    });
    check('which goes on moving', pictures);
    check('the console stays quiet', !complaints.length, complaints);
  },
};
