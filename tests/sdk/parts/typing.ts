import type { Page } from 'playwright-core';
import { BUTTON, FakeController } from '../../browser/fake-controller.ts';
import { watchGameWorkers } from '../../browser/game-workers.ts';
import { followNameInGame } from '../../browser/name-in-game.ts';
import type { Check } from '../../lib/checklist.ts';
import { JAR, PHONE, play } from '../shopper.ts';
import type { Part } from '../shopper.ts';

declare global {
  var loudness: () => number;
}

const LONGER_THAN_THE_GAME_CHANGES_A_LETTER_MS = 1200;
const TYPE_BUTTON = '.jasm-button-type';

async function openNameEntry(page: Page) {
  await watchGameWorkers(page.context());
  await page.addInitScript(followNameInGame);
  await page.reload();
  await page.waitForFunction(() => !!globalThis.JASM);
  await play(page, { jar: '/letters.jar' });
  await page.waitForSelector(TYPE_BUTTON);
}

const lettersAre = (page: Page, isOn: boolean) =>
  page.waitForSelector(`${TYPE_BUTTON}[aria-pressed="${isOn}"]`, { state: 'attached' }).then(
    () => true,
    () => false,
  );

async function checkName(page: Page, check: Check, whatHolds: string, name: string) {
  const hasIt = await page
    .waitForFunction((name) => nameInGame === name, name)
    .then(
      () => true,
      () => false,
    );
  check(whatHolds, hasIt, await page.evaluate(() => globalThis.nameInGame));
}

export const typing: Part = {
  name: 'typing',
  async run({ visit, check, shoot }) {
    const { page, complaints } = await visit();
    await openNameEntry(page);
    await page.keyboard.press('1');
    check('letters come by themselves when the game asks for a name', await lettersAre(page, true));
    await page.keyboard.type('Rosy');
    await checkName(page, check, 'what is typed goes into the game', 'name ROSY');
    await page.keyboard.press('Backspace');
    await page.keyboard.type('a');
    await checkName(page, check, 'Backspace erases', 'name ROSA');
    await shoot(page, 'typing');
    await page.click(TYPE_BUTTON);
    check('the button ends it', await lettersAre(page, false));
    await page.waitForTimeout(LONGER_THAN_THE_GAME_CHANGES_A_LETTER_MS);
    await page.keyboard.press('2');
    await checkName(page, check, "and keys are the game's again", 'name ROSAA');
    check('the console stays quiet', !complaints.length, complaints);
  },
};

export const typingOnPhone: Part = {
  name: 'typing on a phone',
  async run({ visit, check, shoot }) {
    const { page } = await visit('/', PHONE);
    await openNameEntry(page);
    await page.tap('.jasm-digits [data-key="1"]');
    await page.tap(TYPE_BUTTON);
    check(
      "a tap opens the phone's keyboard",
      await page.waitForFunction(() => document.activeElement?.classList.contains('type-field')).then(() => true),
    );
    await page.keyboard.insertText('Ella');
    await checkName(page, check, 'a word goes into the game', 'name ELLA');
    await shoot(page, 'typing-phone');
    await page.keyboard.press('Enter');
    await checkName(page, check, 'Enter ends the name', 'done ELLA');
  },
};

export const typingByController: Part = {
  name: 'typing by controller',
  async run({ visit, check, shoot }) {
    const { page, context } = await visit();
    const { A, B, X, DOWN, RIGHT } = BUTTON;
    const controller = await FakeController.bring(page, context);
    await openNameEntry(page);
    await controller.plugIn();
    await page.keyboard.press('1');
    await lettersAre(page, true);
    await controller.press(DOWN);
    await page.waitForSelector('.typer.spell');
    await controller.press(A, RIGHT, A);
    await checkName(page, check, 'A writes a letter', 'name TY');
    await controller.press(X);
    await checkName(page, check, 'X takes it away', 'name T');
    await shoot(page, 'typing-controller');
    await controller.press(B);
    check('B puts the letters away', await lettersAre(page, false));
  },
};

export const phoneScreens: Part = {
  name: 'phone screens',
  async run({ visit, check, shoot }) {
    const { page, complaints } = await visit();
    await play(page, { jar: '/screens.jar' });
    await page.waitForSelector('.ps[data-kind="list"]');
    check(
      'soft keys are labelled once',
      await page.waitForSelector('.jasm-soft >> text=Back').then(() => page.isHidden('.ps-bar')),
    );
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.activeElement?.matches('.ps[data-kind="form"] input'));
    await page.keyboard.type('Rosy');
    check('a field takes letters', (await page.inputValue('.ps input')) === 'Rosy');
    await shoot(page, 'phone-screen');
    await page.click('.jasm-soft >> text=Back');
    check(
      'a soft key under the picture goes back',
      await page.waitForSelector('.ps[data-kind="list"]').then(() => true),
    );
    check('the console stays quiet', !complaints.length, complaints);
  },
};

function measureLoudness() {
  const listeners: AnalyserNode[] = [];
  AudioNode.prototype.connect = new Proxy(AudioNode.prototype.connect, {
    apply(connect, from: AudioNode, args: unknown[]) {
      if (args[0] instanceof AudioDestinationNode) {
        const listener = from.context.createAnalyser();
        Reflect.apply(connect, from, [listener]);
        listeners.push(listener);
      }
      const result: unknown = Reflect.apply(connect, from, args);
      return result;
    },
  });
  globalThis.loudness = () => {
    const wave = new Float32Array(2048);
    let loudest = 0;
    for (const listener of listeners) {
      listener.getFloatTimeDomainData(wave);
      loudest = Math.max(loudest, ...wave);
    }
    return loudest;
  };
}

export const sound: Part = {
  name: 'sound',
  async run({ visit, check }) {
    const { page, context } = await visit();
    await context.addInitScript(measureLoudness);
    await page.reload();
    await page.waitForFunction(() => !!globalThis.JASM);
    await play(page);
    await page.keyboard.press('Enter');
    const isHeard = () =>
      page
        .waitForFunction(() => loudness() > 0.001)
        .then(
          () => true,
          () => false,
        );
    const isQuiet = async () => {
      await page.waitForTimeout(300);
      return (await page.evaluate(() => loudness())) < 0.0005;
    };
    check('the game is heard', await isHeard());
    await page.evaluate(() => firstPlayer.changeSettings({ muted: true }));
    check('muted, it is not', await isQuiet());
    await page.evaluate(async (jar) => {
      globalThis.secondPlayer = JASM.createPlayer('#second', { jar });
      await secondPlayer.play();
      void secondPlayer.press('fire');
    }, JAR);
    check('a second player is heard next to it', await isHeard());
    await page.evaluate(() => secondPlayer.pause());
    check('until it pauses', await isQuiet());
    await page.evaluate(async () => {
      await secondPlayer.close();
      firstPlayer.changeSettings({ muted: false });
    });
    check('closing one player leaves the sound of the other', await isHeard());
  },
};
