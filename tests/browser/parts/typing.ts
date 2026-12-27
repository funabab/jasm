import { must } from '../../../tools/lib/args.ts';
import type { Message, PageMessages, WorkerAnswer } from '../../../web/src/emulator/messages.ts';
import { PHONE, WIDE } from '../browsers.ts';
import { BUTTON, FakeController } from '../fake-controller.ts';
import { watchGameWorkers } from '../game-workers.ts';
import { part } from '../runner.ts';
import type { Check } from '../../lib/checklist.ts';
import { NAME_ENTRY_JAR } from '../test-files.ts';
import type { Visitor } from '../visitor.ts';

declare global {
  var nameInGame: string | undefined;
}

const LONGER_THAN_THE_BAR_STAYS_MS = 2600;

const followNameInGame = () => {
  const requestId = -7;
  let log = '';
  let followed: Worker | undefined;
  const readAnswer = ({ data }: MessageEvent<Message<PageMessages> | WorkerAnswer>) => {
    if (data.type !== 'answer' || data.to !== 'log' || data.id !== requestId) return;
    log += data.value ?? '';
    const names = log.split('\n').filter((line) => /^(name|done)/.test(line));
    globalThis.nameInGame = names.at(-1)?.trimEnd();
  };
  setInterval(() => {
    const worker = gameWorkers.at(-1)?.worker;
    if (worker !== followed) worker?.addEventListener('message', readAnswer);
    followed = worker;
    worker?.postMessage({ type: 'log', id: requestId });
  }, 100);
};

class NameEntry {
  readonly #visitor: Visitor;
  readonly #check: Check;

  constructor(visitor: Visitor, check: Check) {
    this.#visitor = visitor;
    this.#check = check;
  }

  async openGame(): Promise<void> {
    const visitor = this.#visitor;
    await visitor.openLibrary();
    await visitor.addFile(NAME_ENTRY_JAR);
    await visitor.confirm();
    await visitor.confirmScreenSize();
    await visitor.ownFileIsChosen();
    await visitor.click('#go');
    this.#check(
      'a game that draws its own name entry has a button for letters, which is off',
      (await visitor.gameStarts()) &&
        (await visitor.until(() => !el('#type').hidden)) &&
        (await this.lettersAreOn(false)),
    );
  }

  lettersAreOn(isOn: boolean): Promise<boolean> {
    return this.#visitor.until((isOn) => el('#type').getAttribute('aria-pressed') === String(isOn), isOn);
  }

  async checkGameHas(whatHolds: string, name: string): Promise<void> {
    const hasIt = await this.#visitor.until((name) => nameInGame === name, name);
    const found = await this.#visitor.evaluate(() => nameInGame);
    this.#check(hasIt ? whatHolds : `${whatHolds}, not ${found}`, hasIt);
  }
}

async function typeOnKeyboard(visitor: Visitor, check: Check): Promise<void> {
  const entry = new NameEntry(visitor, check);
  const barIsAway = () => visitor.evaluate(() => el('.bar').classList.contains('away'));
  await entry.openGame();
  await visitor.keyboard.press('1');
  check('letters come by themselves when the game asks for a name', await entry.lettersAreOn(true));
  await visitor.mouse.move(700, 450);
  await visitor.keyboard.type('Rosy');
  await entry.checkGameHas('what is typed goes into the game', 'name ROSY');
  await visitor.keyboard.press('Backspace');
  await visitor.keyboard.type('a');
  await entry.checkGameHas('Backspace erases', 'name ROSA');
  await visitor.waitForTimeout(LONGER_THAN_THE_BAR_STAYS_MS);
  check('the bar stays as long as keys are letters', !(await barIsAway()));
  await visitor.saveShot('typed');
  await visitor.click('#type');
  check('its button ends that', await entry.lettersAreOn(false));
  await visitor.mouse.move(700, 450);
  check('and then the bar goes', await visitor.until(() => el('.bar').classList.contains('away')));
  await visitor.keyboard.press('2');
  await entry.checkGameHas("keys are the game's again", 'name ROSAA');
  await visitor.clickInBar('#type');
  check(
    'the button starts letters again and gives the keys back to the game',
    (await entry.lettersAreOn(true)) && (await visitor.until(() => !focused().closest('.bar'))),
  );
  await visitor.keyboard.press('Enter');
  await entry.checkGameHas('Enter ends the name', 'done ROSAA');
  check("after that, keys are the game's by themselves", await entry.lettersAreOn(false));
}

async function typeOnPhone(visitor: Visitor, check: Check): Promise<void> {
  const entry = new NameEntry(visitor, check);
  const keyboardIsOpen = () => visitor.until(() => focused().matches('.type-field'));
  await entry.openGame();
  const one = must(await visitor.locator('.digits [data-key="1"]').boundingBox(), 'the key 1');
  await visitor.touchscreen.tap(one.x + one.width / 2, one.y + one.height / 2);
  check(
    'the button asks for a tap when the game asks for a name',
    (await visitor.until(() => el('#type').classList.contains('asks'))) && (await entry.lettersAreOn(false)),
  );
  await visitor.saveShot('asks');
  await visitor.tap('#type');
  check("a tap opens the phone's keyboard", (await entry.lettersAreOn(true)) && (await keyboardIsOpen()));
  await visitor.keyboard.insertText('Ella');
  await entry.checkGameHas('a word goes into the game', 'name ELLA');
  check('the keyboard stays open', await visitor.evaluate(() => focused().matches('.type-field')));
  await visitor.evaluate(() => {
    const field = el('.type-field', HTMLInputElement);
    field.value = 'Emma';
    field.dispatchEvent(new Event('input'));
  });
  await entry.checkGameHas('so does a word the keyboard puts in its place', 'name EMMA');
  await visitor.saveShot('typed');
  await visitor.keyboard.press('Enter');
  await entry.checkGameHas('Enter ends the name', 'done EMMA');
}

async function typeByController(visitor: Visitor, check: Check, controller: FakeController): Promise<void> {
  const { A, B, X, DOWN, RIGHT } = BUTTON;
  const entry = new NameEntry(visitor, check);
  await entry.openGame();
  await visitor.keyboard.press('1');
  await entry.lettersAreOn(true);
  await controller.plugIn();
  await controller.press(DOWN);
  check(
    "for a controller, letters stand in the keypad's place",
    await visitor.until(
      () => focused().closest('.typer.spell') && getComputedStyle(el('#keypad')).visibility === 'hidden',
    ),
  );
  await controller.press(A, RIGHT, A);
  await entry.checkGameHas('A writes a letter', 'name TY');
  await controller.press(X);
  await entry.checkGameHas('X takes it away', 'name T');
  await visitor.saveShot('letters');
  await controller.press(B);
  check(
    'B puts the letters away',
    (await entry.lettersAreOn(false)) && !(await visitor.locator('.typer.spell').count()),
  );
  await controller.press(A);
  await entry.checkGameHas("and A is the game's again", 'done T');
}

export const typingParts = [
  part('typing', WIDE, async (visitor, check, context) => {
    await watchGameWorkers(context);
    await context.addInitScript(followNameInGame);
    await typeOnKeyboard(visitor, check);
  }),
  part('typing in Safari', { ...WIDE, usesSafari: true }, async (visitor, check, context) => {
    await watchGameWorkers(context);
    await context.addInitScript(followNameInGame);
    await typeOnKeyboard(visitor, check);
  }),
  part('typing on a phone', PHONE, async (visitor, check, context) => {
    await watchGameWorkers(context);
    await context.addInitScript(followNameInGame);
    await typeOnPhone(visitor, check);
  }),
  part('typing by controller', WIDE, async (visitor, check, context) => {
    await watchGameWorkers(context);
    await context.addInitScript(followNameInGame);
    const controller = await FakeController.bring(visitor, context, { isPluggedIn: false });
    await typeByController(visitor, check, controller);
  }),
];
