import type { Page } from 'playwright-core';
import { FakeController, BUTTON } from '../../browser/fake-controller.ts';
import { eventually } from '../../lib/eventually.ts';
import { hasNoWorkers, JAR, open, PATIENCE_MS, PHONE, play, reaches } from '../shopper.ts';
import type { Part } from '../shopper.ts';

const shape = (page: Page) =>
  page.evaluate(() => {
    const box = (name: string) => {
      const el = document.querySelector(`#first ${name}`);
      const { left, right, top, bottom, width } = el?.getBoundingClientRect() ?? new DOMRect();
      return { left, right, top, bottom, isShown: width > 0 };
    };
    return {
      bar: box('.jasm-bar'),
      picture: box('.jasm-screen'),
      soft: box('.jasm-soft'),
      arrows: box('.jasm-arrows'),
      digits: box('.jasm-digits'),
    };
  });

type Shape = Awaited<ReturnType<typeof shape>>;

async function shapeOnce(page: Page, isAsWanted: (shape: Shape) => boolean): Promise<Shape> {
  let found = await shape(page);
  await eventually(async () => {
    found = await shape(page);
    return isAsWanted(found);
  }, PATIENCE_MS);
  return found;
}

export const touch: Part = {
  name: 'touch',
  async run({ visit, check, shoot }) {
    const { page, complaints } = await visit('/', { ...PHONE });
    await open(page, { jar: JAR });
    await page.tap('#first .jasm-cover button');
    await reaches(page, 'running');
    const upright = await shape(page);
    check('the keypad appears by itself', upright.arrows.isShown && upright.digits.isShown);
    check(
      'under the picture, the toolbar above it',
      upright.bar.bottom <= upright.picture.top &&
        upright.picture.bottom <= upright.soft.top &&
        upright.soft.bottom <= upright.arrows.top,
      upright,
    );
    await shoot(page, 'touch');
    await page.tap('[title=Settings]');
    const tuned = await shape(page);
    check(
      'the settings take the place of the keypad',
      !tuned.arrows.isShown && !tuned.digits.isShown && (await page.isVisible('.jasm-settings')),
    );
    await shoot(page, 'touch-settings');
    await page.tap('[title=Settings]');

    await page.evaluate(() => {
      Object.defineProperty(document, 'fullscreenEnabled', { value: false, configurable: true });
    });
    await page.tap('[title="Full screen"]');
    const coversPage = ({ digits, bar }: Shape) => digits.isShown && digits.bottom <= 844 && bar.top < 20;
    const full = await shapeOnce(page, coversPage);
    check('without full screen from the browser it covers the page', coversPage(full), full);
    await shoot(page, 'touch-full');
    await page.setViewportSize({ width: 844, height: 390 });
    const isBetweenKeys = ({ arrows, picture, digits }: Shape) =>
      picture.isShown && arrows.right <= picture.left && picture.right <= digits.left;
    const across = await shapeOnce(page, isBetweenKeys);
    check('sideways the arrows are left and the digits right of the picture', isBetweenKeys(across), across);
    check('the soft keys are on the side of the arrows', across.soft.right <= across.picture.left);
    check(
      'everything fits',
      across.arrows.bottom <= 390 && across.digits.bottom <= 390 && across.picture.bottom <= 390,
      across,
    );
    await shoot(page, 'touch-across');
    check('the toolbar goes away', await eventually(() => page.isHidden('.jasm-bar'), PATIENCE_MS));
    await page.tap('.jasm-screen');
    check('and comes back when the picture is touched', await page.isVisible('.jasm-bar'));
    await page.tap('[title="Leave full screen"]');
    check(
      'and leaves it again',
      await eventually(() => page.evaluate(() => !document.querySelector('.jasm-full')), PATIENCE_MS),
    );
    check('the console stays quiet', !complaints.length, complaints);
  },
};

export const controllerAlone: Part = {
  name: 'controller alone',
  async run({ visit, check, shoot, site }) {
    const { page, context } = await visit();
    const controller = await FakeController.bring(page, context, { isPluggedIn: false });
    await page.goto(site.address);
    await page.waitForFunction(() => !!globalThis.JASM);
    await open(page, { jar: JAR }, { saves: true });
    await controller.plugIn();
    await controller.press(BUTTON.A);
    await controller.press(BUTTON.A);
    check('A presses Play', await reaches(page, 'running'));
    await controller.setButton(BUTTON.UP, true);
    check('the D-pad goes to the game', (await page.locator('[data-key=up].jasm-down').count()) === 1);
    await controller.setButton(BUTTON.UP, false);
    await controller.press(BUTTON.MENU);
    check('Menu opens the settings', await page.isVisible('.jasm-settings'));
    await controller.press(BUTTON.DOWN, BUTTON.RIGHT);
    check(
      'the D-pad changes the upscaler',
      await page.evaluate(() => firstPlayer.settings.upscaler === 'xbr'),
      await page.evaluate(() => firstPlayer.settings.upscaler),
    );
    await controller.press(BUTTON.R1);
    check('R1 goes to the next page', await page.isVisible('role=tab[name=Controls][selected]'));
    await page.focus('[data-focus="controller fire"]');
    await controller.press(BUTTON.A, BUTTON.Y);
    const mapping = await page.evaluate(
      () => `${firstPlayer.settings.controller.b3} ${firstPlayer.settings.controller.b0}`,
    );
    check('A then Y gives OK to Y, and Y’s key to A', mapping === 'fire 0', mapping);
    await shoot(page, 'controller');
    await page.focus('[data-focus="tab Controls"]');
    await controller.press(BUTTON.UP);
    check(
      'up from the pages leads to the toolbar',
      await page.evaluate(() => !!document.activeElement?.closest('.jasm-bar')),
    );
    await controller.press(BUTTON.B);
    check('B closes the settings', await page.isHidden('.jasm-settings'));
    check('and the game goes on', await reaches(page, 'running'));
    await page.evaluate(async (jar) => {
      globalThis.secondPlayer = JASM.createPlayer('#second', { jar });
      await secondPlayer.play();
    }, JAR);
    await page.click('#second .jasm-screen');
    await controller.setButton(BUTTON.DOWN, true);
    check(
      'with two players it works the one used last',
      (await page.locator('#second .jasm-down').count()) === 1 &&
        (await page.locator('#first .jasm-down').count()) === 0,
    );
    await controller.setButton(BUTTON.DOWN, false);
  },
};

export const embedding: Part = {
  name: 'embedding',
  async run({ visit, check, shoot }) {
    const strict = await visit('/strict');
    await play(strict.page);
    check(
      'it plays under a strict content security policy',
      (await strict.page.evaluate(() => firstPlayer.state)) === 'running',
    );
    check('nothing is refused there', !strict.complaints.length, strict.complaints);
    const font = await strict.page.evaluate(
      () => getComputedStyle(document.querySelector('.jasm-bar button') ?? document.body).backgroundColor,
    );
    check('and it has its styles', font !== 'rgb(0, 0, 255)', font);
    await strict.context.close();

    const { page } = await visit();
    await play(page);
    const styles = () =>
      page.evaluate(() => {
        const button = getComputedStyle(document.querySelector('.jasm-bar button') ?? document.body);
        return `${button.backgroundColor} ${button.textTransform} ${button.paddingTop}`;
      });
    check(
      'a page’s rules for all buttons do not reach it',
      (await styles()) === 'rgba(0, 0, 0, 0) none 0px',
      await styles(),
    );
    await page.addStyleTag({
      content: '.jasm-bar button { background: rgb(255, 159, 200) } .jasm { --jasm-radius: 20px }',
    });
    check('one class is enough to change a part', (await styles()).startsWith('rgb(255, 159, 200)'), await styles());
    check(
      'variables change all of them',
      (await page.evaluate(
        () => getComputedStyle(document.querySelector('.jasm-screen') ?? document.body).borderTopLeftRadius,
      )) === '20px',
    );
    await shoot(page, 'restyled');
    await page.evaluate(() => firstPlayer.close());
    await page.evaluate(async (jar) => {
      const shadow = document.querySelector('#first')?.attachShadow({ mode: 'open' });
      const place = document.createElement('div');
      shadow?.append(place);
      globalThis.firstPlayer = JASM.createPlayer(place, { jar });
      await firstPlayer.play();
    }, JAR);
    check(
      'in a shadow root it has its styles too',
      await page.locator('.jasm-bar').evaluate((bar) => getComputedStyle(bar).display === 'flex'),
    );
  },
};

export const filesFromElsewhere: Part = {
  name: 'files from elsewhere',
  async run({ site, visit, check }) {
    for (const address of ['/script', '/cdn', '/module-elsewhere']) {
      const { page: other, context, complaints } = await visit(address);
      await play(other);
      check(
        `${address} plays with files from another server`,
        (await other.evaluate(() => firstPlayer.state)) === 'running',
        complaints,
      );
      check('and complains about nothing', !complaints.length, complaints);
      await context.close();
    }
    const { page: withElement } = await visit('/script');
    await withElement.evaluate((jar) => {
      const element = document.createElement('jasm-player');
      element.setAttribute('jar', jar);
      element.setAttribute('autoplay', '');
      element.setAttribute('volume', '0.4');
      element.addEventListener('jasm-state', (e) => {
        if (e instanceof CustomEvent) told.push(['state', String(e.detail)]);
      });
      document.querySelector('#first')?.append(element);
    }, JAR);
    const runs = () =>
      withElement
        .waitForFunction(() => told.at(-1)?.[1] === 'running')
        .then(
          () => true,
          () => false,
        );
    check('<jasm-player> plays', await runs());
    const methods = await withElement.evaluate(async () => {
      const element = document.querySelector('jasm-player');
      if (!element) return 'no element';
      const refusal = await Promise.resolve(Reflect.apply(element.press, element, ['jump'])).then(
        () => 'nothing',
        (e: unknown) => (e instanceof JASM.JasmError ? e.code : 'another error'),
      );
      const picture = await element.screenshot();
      await element.pause();
      const paused = element.player?.state;
      await element.play();
      return `${refusal} ${picture.type} ${paused} ${element.storage === null}`;
    });
    check('it has methods of its own', methods === 'wrong-use image/png paused true', methods);
    await withElement.evaluate(() => {
      const element = document.querySelector('jasm-player');
      if (element) document.querySelector('#second')?.append(element);
    });
    check(
      'and goes on when it is moved',
      await eventually(async () => (await withElement.locator('#second canvas').count()) === 1, PATIENCE_MS),
    );
    await withElement.evaluate(() => document.querySelector('jasm-player')?.remove());
    check('and stops when it is taken out', await hasNoWorkers(withElement));
    check('its page never asked for anything else', !site.requests.some((path) => path.includes('/raw/')));
  },
};

export const dropping: Part = {
  name: 'dropping',
  async run({ visit, check, shoot }) {
    const { page } = await visit();
    await open(page, { drop: true });
    await shoot(page, 'drop');
    check('it asks for a file', await page.isVisible('text=Drop a phone game here'));
    await page.evaluate(async (jar) => {
      const file = new File([await (await fetch(jar)).arrayBuffer()], 'mine.jar');
      const files = new DataTransfer();
      files.items.add(file);
      const root = document.querySelector('.jasm');
      root?.dispatchEvent(new DragEvent('dragover', { dataTransfer: files, bubbles: true, cancelable: true }));
      told.push(['over', document.querySelector('.jasm-drop-text')?.textContent ?? '']);
      root?.dispatchEvent(new DragEvent('drop', { dataTransfer: files, bubbles: true, cancelable: true }));
    }, JAR);
    check(
      'it says to let go',
      await page.evaluate(() => told.some(([name, text]) => name === 'over' && text === 'Let go to play')),
    );
    check('a dropped file plays at once', await reaches(page, 'running'));
    await page.click('[title="Choose another game"]');
    check('the cross goes back to choosing', await reaches(page, 'empty'));
    await page.setInputFiles('.jasm-cover input', 'web/demo/red-route.jar');
    check('a chosen file plays as well', await reaches(page, 'running'));
  },
};
