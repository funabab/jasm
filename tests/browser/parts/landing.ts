import type { BrowserContext } from 'playwright-core';
import { WIDE } from '../browsers.ts';
import { BUTTON, FakeController } from '../fake-controller.ts';
import { site } from '../options.ts';
import { part } from '../runner.ts';
import type { Check } from '../../lib/checklist.ts';
import { eventually } from '../visitor.ts';
import type { Visitor } from '../visitor.ts';

const FONTS_COME_AFTER_MS = 1500;
const ONE_MOVE_OF_ITS_OWN_MS = 900;
const ONE_STEP_OF_THE_SNAKE_MS = 500;
const BRIGHT = 170;

const delayFonts = (context: BrowserContext) =>
  context.route(/\.woff2$/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, FONTS_COME_AFTER_MS));
    await route.continue().catch(() => {});
  });

const whichFeaturesHaveCome = (visitor: Visitor) =>
  visitor.evaluate(
    (bright) =>
      els('.board [data-art]', HTMLCanvasElement).map((canvas) => {
        const pixels = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data;
        const isDrawn = pixels?.some((value, i) => i % 4 === 0 && value > bright);
        const words = canvas.closest('article')?.querySelectorAll<HTMLElement>('h3, p') ?? [];
        const isShown = [canvas, ...words].every((element) => {
          const { opacity, visibility } = getComputedStyle(element);
          return opacity === '1' && visibility === 'visible' && !element.style.mask;
        });
        return isDrawn === true && words.length > 0 && isShown;
      }),
    BRIGHT,
  );

async function checkFeatures(visitor: Visitor, check: Check): Promise<void> {
  const cameEarly = (await whichFeaturesHaveCome(visitor)).some(Boolean);
  const count = await visitor.locator('.board [data-art]').count();
  let haveCome = 0;
  for (let i = 0; i < count; i++) {
    await visitor.evaluate(
      (i) => els('.board [data-art]')[i]?.scrollIntoView({ behavior: 'instant', block: 'center' }),
      i,
    );
    haveCome += Number(await eventually(async () => (await whichFeaturesHaveCome(visitor))[i]));
  }
  check(`the six features wait to be seen, then each comes (${haveCome})`, !cameEarly && count === 6 && haveCome === 6);
}

async function checkControllerDrawing(visitor: Visitor, controller: FakeController, check: Check): Promise<void> {
  const drawing = () => visitor.evaluate(() => el('.pad-place canvas', HTMLCanvasElement).toDataURL());
  const changesFrom = (before: string) =>
    visitor.until((before) => el('.pad-place canvas', HTMLCanvasElement).toDataURL() !== before, before);
  const isMakeShown = (name: string) =>
    visitor.until((name) => el('[data-make][aria-pressed=true]').textContent.trim() === name, name);

  await visitor.evaluate(() => el('.by-pad').scrollIntoView({ behavior: 'instant', block: 'center' }));
  check('the controller plays by itself', await changesFrom(await drawing()));
  const shapes = new Set<string>();
  for (const make of ['PlayStation', 'Xbox', 'Nintendo', 'Controller']) {
    await visitor.click(`[data-make=${make}]`);
    shapes.add(await drawing());
  }
  check('it is drawn in four kinds', shapes.size === 4 && (await isMakeShown('Generic')));

  await controller.plugIn('Wireless Controller (Vendor: 054c)');
  const isRecognised = await isMakeShown('PlayStation');
  await controller.setButton(BUTTON.B, true);
  await visitor.waitForTimeout(250);
  const whileHeld = await drawing();
  await visitor.waitForTimeout(ONE_MOVE_OF_ITS_OWN_MS);
  const holdsStill = whileHeld === (await drawing());
  await controller.setButton(BUTTON.B, false);
  await controller.setButton(BUTTON.Y, true);
  check("the visitor's own controller takes its place", isRecognised && holdsStill && (await changesFrom(whileHeld)));
  await controller.setButton(BUTTON.Y, false);
  await controller.unplug();
}

async function checkSnake(visitor: Visitor, check: Check): Promise<void> {
  const field = () => visitor.evaluate(() => el('.snake', HTMLCanvasElement).toDataURL());
  const scrollToFoot = () => visitor.evaluate(() => scrollTo({ top: 1e6, behavior: 'instant' }));
  const eats = () => visitor.until(() => parseInt(el('.snake-score').textContent) > 2);
  const startsOverOutOfSight = async () => {
    await visitor.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    return visitor.until(
      () => parseInt(el('.snake-score').textContent) === 0 && document.activeElement === document.body,
    );
  };

  await scrollToFoot();
  check('the snake eats by itself', await eats());
  await visitor.focus('.snake');
  await visitor.keyboard.press('ArrowUp');
  check('the arrow keys steer it', await visitor.until(() => el('.snake-score').textContent.includes('Best')));
  const isBack = await startsOverOutOfSight();
  const beginning = await field();
  await visitor.waitForTimeout(ONE_STEP_OF_THE_SNAKE_MS);
  check('out of sight it stops and goes back to its beginning', isBack && (await field()) === beginning);
  await scrollToFoot();
  check('seen again it starts anew', (await eats()) && (await field()) !== beginning);
  check('and every dot is back', (await startsOverOutOfSight()) && (await field()) === beginning);
}

export const landingParts = [
  part('landing', { ...WIDE, serviceWorkers: 'block' }, async (visitor, check, context) => {
    const controller = await FakeController.bring(visitor, context, { isPluggedIn: false });
    await delayFonts(context);
    await visitor.goto(site);
    check(
      'the streaks at the headline are drawn, though its letters come late',
      await visitor.until(() => {
        const canvas = el('.streaks', HTMLCanvasElement);
        return (
          canvas.width && canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data.some(Boolean)
        );
      }),
    );
    await visitor.saveShot('top');
    await visitor.evaluate(() => el('#play').scrollIntoView({ behavior: 'instant', block: 'end' }));
    check('a game plays by itself', await visitor.until(() => el('#play').dataset.state === 'playing'));
    await visitor.saveShot('game');
    await visitor.until(() => document.querySelector('.pad-place canvas'));
    await checkFeatures(visitor, check);
    await checkControllerDrawing(visitor, controller, check);
    await checkSnake(visitor, check);
    await visitor.click('.hero .cta');
    await visitor.waitForSelector('#go');
    check('Open game library opens the library', visitor.path() === '/play/');
  }),
];
