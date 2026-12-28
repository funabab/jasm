import type { Page } from 'playwright-core';
import { JAR, play, reaches } from '../shopper.ts';
import type { Part } from '../shopper.ts';

const toldOf = (page: Page, name: string) =>
  page
    .waitForFunction((wanted) => told.some(([event]) => event === wanted), name)
    .then(
      () => true,
      () => false,
    );

export const saves: Part = {
  name: 'saves',
  async run({ visit, check, shoot }) {
    const { page, complaints } = await visit();
    await play(page, {}, { saves: true });
    await page.keyboard.press('KeyB');
    check('B saves a moment', await toldOf(page, 'moment'));
    await page.click('[title=Settings]');
    await page.click('role=tab[name=Saves]');
    check(
      'it is listed with its picture',
      await page
        .locator('.jasm-moment img')
        .isVisible()
        .then(() => page.waitForSelector('.jasm-moment img').then(() => true)),
    );
    await shoot(page, 'saves');
    await page.click('.jasm-moment');
    check('and opens', await reaches(page, 'running'));
    check('without the settings over it', await page.isHidden('.jasm-settings'));

    await page.evaluate(() => firstPlayer.changeSettings({ upscaler: 'lcd', speed: 2 }));
    await page.evaluate(() => firstPlayer.close());
    const keys = await page.evaluate(() =>
      [...kept.keys()]
        .map((key) => key.replace(/^\w+\//, 'ID/').replace(/\d{9,}/, 'TIME'))
        .toSorted()
        .join(),
    );
    check(
      'it keeps what its documentation says',
      keys ===
        'ID/moments/TIME/memory,ID/moments/TIME/note,ID/moments/TIME/picture,ID/save,ID/screen,ID/settings,settings',
      keys,
    );

    await play(page, {}, { saves: true });
    const restored = await page.evaluate(async () => ({
      upscaler: firstPlayer.settings.upscaler,
      speed: firstPlayer.settings.speed,
      moments: (await firstPlayer.moments()).length,
    }));
    check(
      'settings and moments are there the next time',
      restored.upscaler === 'lcd' && restored.speed === 2 && restored.moments === 1,
      restored,
    );
    await page.evaluate(async (jar) => {
      const bytes = await (await fetch(jar)).arrayBuffer();
      const otherGame = new Uint8Array(bytes.byteLength + 1);
      otherGame.set(new Uint8Array(bytes));
      await firstPlayer.open(otherGame);
      await firstPlayer.play();
    }, JAR);
    const other = await page.evaluate(async () => ({
      upscaler: firstPlayer.settings.upscaler,
      speed: firstPlayer.settings.speed,
      moments: (await firstPlayer.moments()).length,
    }));
    check(
      'another game shares the upscaler, not the speed or the moments',
      other.upscaler === 'lcd' && other.speed === 1 && other.moments === 0,
      other,
    );
    check('the console stays quiet', !complaints.length, complaints);
  },
};

export const failingStorage: Part = {
  name: 'failing storage',
  async run({ visit, check, shoot }) {
    const { page } = await visit();
    await page.evaluate(async (jar) => {
      const refuse = () => Promise.reject(new Error('no room'));
      globalThis.firstPlayer = JASM.createPlayer('#first', {
        jar,
        storage: { load: refuse, save: refuse, remove: refuse, list: refuse },
      });
      firstPlayer.on('error', ({ code }) => told.push(['error', code]));
      await firstPlayer.play();
    }, JAR);
    check('a game plays without its storage', await reaches(page, 'running'));
    check('the visitor is told', (await page.innerText('.jasm-notice')).includes('is not kept'));
    check('and the developer', await page.evaluate(() => told.some(([, code]) => code === 'storage-failed')));
    await shoot(page, 'no-storage');
    const unread = await page.evaluate(async (jar) => {
      const storage = memoryStorage();
      kept.set('mine/save', new Uint8Array([1, 2, 3]));
      const other = JASM.createPlayer('#second', {
        jar,
        gameId: 'mine',
        storage: { ...storage, load: () => Promise.reject(new Error('away')) },
      });
      await other.play();
      await other.close();
      return kept.get('mine/save')?.join();
    }, JAR);
    check('a save that could not be read is never written over', unread === '1,2,3', unread);
  },
};

export const browserStorage: Part = {
  name: 'browser storage',
  async run({ visit, check, site }) {
    const { page } = await visit();
    const playAndTell = () =>
      page.evaluate(async (jar) => {
        globalThis.firstPlayer = JASM.createPlayer('#first', { jar, storage: JASM.browserStorage({ name: 'shop' }) });
        await firstPlayer.play();
        const found = (await firstPlayer.moments()).length;
        await firstPlayer.saveMoment();
        await firstPlayer.close();
        return found;
      }, JAR);
    check('it starts empty', (await playAndTell()) === 0);
    await page.goto(site.address);
    await page.waitForFunction(() => !!globalThis.JASM);
    check('after a reload everything is there', (await playAndTell()) === 1);
  },
};
