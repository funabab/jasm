import type { Page } from 'playwright-core';
import { eventually } from '../../lib/eventually.ts';
import { PATIENCE_MS, play, reaches } from '../shopper.ts';
import type { Part } from '../shopper.ts';

const setting = (page: Page, name: 'upscaler' | 'size' | 'turn' | 'speed' | 'volume' | 'screen') =>
  page.evaluate((wanted) => String(firstPlayer.settings[wanted]), name);

export const settings: Part = {
  name: 'settings',
  async run({ visit, check, shoot }) {
    const { page, complaints } = await visit();
    await play(page);
    await page.click('[title=Settings]');
    check('the game waits while they are open', await reaches(page, 'paused'));
    check('without a storage there is no page for saves', (await page.locator('[role=tab]').count()) === 3);
    check(
      'they stay beside or under the picture',
      await page.evaluate(() => {
        const [picture, panel] = ['.jasm-screen', '.jasm-settings'].map((name) =>
          document.querySelector(name)?.getBoundingClientRect(),
        );
        return !!picture && !!panel && (panel.top >= picture.bottom || panel.left >= picture.right);
      }),
    );
    await page.selectOption('.jasm-page select', { label: 'xBR' });
    check('the upscaler changes', (await setting(page, 'upscaler')) === 'xbr');
    await page.click('text=Half');
    const share = await page.evaluate(() => {
      const [stage, picture] = ['.jasm-stage', '.jasm-screen'].map(
        (name) => document.querySelector(name)?.getBoundingClientRect().width ?? 0,
      );
      return (picture ?? 0) / (stage ?? 1);
    });
    check('Half is half as wide', Math.abs(share - 0.5) < 0.01, share);
    await page.click('text=Whole');
    const scale = await page.evaluate(
      () => ((document.querySelector('.jasm-screen')?.getBoundingClientRect().width ?? 0) * devicePixelRatio) / 240,
    );
    check(
      'Whole is a whole number of pixels for each of the game’s',
      Math.abs(scale - Math.round(scale)) < 0.01,
      scale,
    );
    await page.click('text=Fill');
    await page.click('.jasm-page button:text-is("Left")');
    const isWide = () =>
      page.evaluate(() => {
        const box = document.querySelector('.jasm-screen')?.getBoundingClientRect();
        return !!box && box.width > box.height;
      });
    check('turning the picture turns its frame', await eventually(isWide, PATIENCE_MS));
    await page.click('text=Off');

    await page.click('role=tab[name=Controls]');
    await page.click('[data-focus="keyboard fire"]');
    await page.keyboard.press('KeyZ');
    check(
      'a key can be given to OK',
      await page.evaluate(() => firstPlayer.settings.keyboard.KeyZ === 'fire' && !firstPlayer.settings.keyboard.Enter),
    );
    await page.click('[data-focus="keyboard softl"]');
    await page.keyboard.press('Escape');
    check('Escape leaves a key as it was', await page.evaluate(() => firstPlayer.settings.keyboard.KeyQ === 'softl'));
    check('and the settings open', await page.isVisible('.jasm-settings'));
    await page.click('text=Reset the keys');
    check('Reset brings them back', await page.evaluate(() => firstPlayer.settings.keyboard.Enter === 'fire'));
    await shoot(page, 'keys');

    await page.click('role=tab[name=Game]');
    await page.focus('[type=range]');
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowLeft');
    check(
      'the volume follows its slider',
      Math.abs(Number(await setting(page, 'volume')) - 0.6) < 0.01,
      await setting(page, 'volume'),
    );
    await page.selectOption('[data-focus=screen]', '128 × 160');
    check('another screen asks for a new start', await page.isVisible('text=needs a new start'));
    check('and has not started it by itself', await page.evaluate(() => firstPlayer.screen?.width === 240));
    await page.click('text=Start again');
    await reaches(page, 'running');
    check('which has the screen', await page.evaluate(() => firstPlayer.screen?.width === 128));
    await page.click('[title=Settings]');
    await page.click('text=Start over');
    await page.click('text=Cancel');
    check('Start over asks before it does', await page.isVisible('text=Start over'));
    await page.keyboard.press('Escape');
    check('Escape closes the settings', await page.isHidden('.jasm-settings'));
    check('and the game goes on', await reaches(page, 'running'));
    check('the console stays quiet', !complaints.length, complaints);
  },
};

export const options: Part = {
  name: 'options',
  async run({ visit, check }) {
    const { page } = await visit();
    await play(page, { settings: { volume: 0.3, upscaler: 'pixels' } });
    check('settings of the developer count', (await setting(page, 'upscaler')) === 'pixels');
    const steps = await page.evaluate(() => {
      const seen: string[] = [];
      const tell = () => seen.push(`${firstPlayer.settings.upscaler} ${firstPlayer.settings.volume}`);
      firstPlayer.changeSettings({ volume: 0.9 });
      firstPlayer.update({ settings: { volume: 0.3, upscaler: 'pixels' } });
      tell();
      firstPlayer.update({ settings: { volume: 0.5, upscaler: 'pixels' } });
      tell();
      return seen.join();
    });
    check('an update changes only what the developer changed', steps === 'pixels 0.9,pixels 0.5', steps);
    const counts = await page.evaluate(() => {
      const before = told.length;
      firstPlayer.update({ settings: { volume: 0.5, upscaler: 'pixels', keyboard: { KeyX: 'fire' } } });
      const once = told.length - before;
      firstPlayer.update({ settings: { volume: 0.5, upscaler: 'pixels', keyboard: { KeyX: 'fire' } } });
      return `${once} ${told.length - before}`;
    });
    check('and the same values again change nothing', counts === '1 1', counts);
    const wrong = await page.evaluate(() => {
      try {
        firstPlayer.changeSettings({ volume: 7 });
        return 'nothing';
      } catch (e) {
        return e instanceof JASM.JasmError ? e.message : '';
      }
    });
    check('a wrong value is named', wrong.includes('volume'), wrong);
  },
};
