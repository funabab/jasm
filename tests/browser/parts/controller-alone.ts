import { PHONE, WIDE } from '../browsers.ts';
import type { VisitorOptions } from '../browsers.ts';
import { BUTTON, FakeController } from '../fake-controller.ts';
import { part } from '../runner.ts';
import type { Check } from '../../lib/checklist.ts';
import { PHONE_SCREENS_JAR } from '../test-files.ts';
import type { Visitor } from '../visitor.ts';

interface Player {
  visitor: Visitor;
  check: Check;
  controller: FakeController;
}

const { A, B, X, Y, R1, MENU, UP, DOWN, RIGHT } = BUTTON;
const TABS = ['Game', 'Saves', 'Controls', 'Picture', 'Sound'];

const focusedControl = (visitor: Visitor) =>
  visitor.evaluate(() => {
    const control = focused();
    const name = control.dataset.f ?? control.dataset.k ?? `${control.id} ${control.className}`;
    return control.matches(':focus-visible') ? name : `not marked: ${name}`;
  });

const focusIsOn = (visitor: Visitor, name: string) =>
  visitor.until((name) => [focused().dataset.f, focused().dataset.k, focused().id].includes(name), name);

const controlsNothingLeadsTo = (visitor: Visitor, scope: string) =>
  visitor.evaluate(async (scope) => {
    const { moveFocus, focusableIn } = await import('/raw/src/player/interface/focus-navigation.ts');
    const container = el(scope);
    const focusedBefore = focused();
    const controls = focusableIn(container);
    const reached = new Set(controls.slice(0, 1));
    const takesLeftAndRight = 'select, [role=tab], input[type=range], input[type=number]';
    for (const control of reached)
      for (const direction of ['up', 'down', 'left', 'right'] as const) {
        const isSideways = direction === 'left' || direction === 'right';
        if (isSideways && control.matches(takesLeftAndRight)) continue;
        control.focus();
        moveFocus(container, direction);
        reached.add(focused());
      }
    focusedBefore.focus({ focusVisible: true });
    return controls
      .filter((control) => !reached.has(control))
      .map((control) => control.dataset.f ?? control.textContent.trim().slice(0, 30));
  }, scope);

async function checkAllCanBeReached({ visitor, check }: Player, place: string, scope: string): Promise<void> {
  const unreachable = await controlsNothingLeadsTo(visitor, scope);
  check([`every control ${place} can be reached`, ...unreachable].join(', not: '), !unreachable.length);
}

async function pressUntil(
  { controller }: Player,
  button: typeof UP | typeof DOWN | typeof RIGHT,
  isThere: () => Promise<boolean>,
) {
  for (let presses = 0; presses < 30 && !(await isThere()); presses++) await controller.press(button);
}

async function useLibrary(player: Player): Promise<void> {
  const { visitor, check, controller } = player;
  const drawerIsOpen = (isOpen: boolean) =>
    visitor.until((isOpen) => el('#drawer', HTMLDialogElement).open === isOpen, isOpen);
  const isTyping = () => visitor.evaluate(() => el('#find').classList.contains('typing'));

  await controller.press(UP);
  check(
    'up from the shelf is the maker',
    (await visitor.until(() => /maker/.test(focused().id + focused().className))) &&
      !(await focusedControl(visitor)).startsWith('not marked'),
  );
  await controller.press(UP);
  check(
    'then the bar at the top',
    (await visitor.until(() => focused().closest('.top') && !focused().matches('#maker, .maker'))) &&
      !(await focusedControl(visitor)).startsWith('not marked'),
  );
  await visitor.saveShot('bar');
  if (await visitor.isVisible('.top .add')) {
    await pressUntil(player, RIGHT, () => visitor.evaluate(() => focused().matches('.add')));
  } else {
    await controller.press(X);
    await visitor.waitForSelector('#drawer[open]');
    await pressUntil(player, DOWN, () => visitor.evaluate(() => /Add games/.test(focused().textContent)));
  }
  await controller.press(A);
  check('Add games opens', await visitor.until(() => /folder/i.test(el('#drawer[open]').textContent)));
  await checkAllCanBeReached(player, 'in it', '#drawer');
  await controller.press(B);
  await drawerIsOpen(false);
  await controller.press(DOWN, DOWN);
  check('down leads back to the shelf', await focusIsOn(visitor, 'go'));
  await controller.press(X);
  await drawerIsOpen(true);
  await checkAllCanBeReached(player, 'of the settings', '#drawer');
  await controller.press(DOWN);
  check('what has the focus is marked', !(await focusedControl(visitor)).startsWith('not marked'));
  await visitor.saveShot('drawer');
  await controller.press(B);
  await drawerIsOpen(false);

  await controller.press(Y);
  await visitor.waitForSelector('#find[open]');
  check('the search has letters to choose from', await focusIsOn(visitor, 't'));
  await controller.press(A, UP, A, X, Y);
  check('which write', await visitor.until(() => el('#q', HTMLInputElement).value === 't '));
  await visitor.saveShot('search');
  await visitor.waitForSelector('#hits li:nth-child(20)');
  await pressUntil(player, DOWN, async () => !(await isTyping()));
  let timesOutOfSight = 0;
  for (const [button, times] of [
    [DOWN, 12],
    [UP, 9],
  ] as const)
    for (let i = 0; i < times; i++) {
      await controller.press(button);
      if (!(await visitor.chosenResultIsInSight())) timesOutOfSight++;
    }
  check(
    `the chosen result stays in sight (${timesOutOfSight} times out of it)`,
    !timesOutOfSight && !(await isTyping()),
  );
  await pressUntil(player, UP, isTyping);
  check(
    'up from the first result are the letters again',
    await visitor.until(() => el('#find').classList.contains('typing') && el('#find').scrollTop === 0),
  );
  await controller.press(DOWN, DOWN, DOWN, DOWN, DOWN);
  check(
    'down from them are the results',
    await visitor.until(
      () => els('#hits [aria-selected]').findIndex((row) => row.getAttribute('aria-selected') === 'true') > 0,
    ),
  );
  await controller.press(B);
  await visitor.until(() => !el('#find', HTMLDialogElement).open);
}

async function useSettingsOfGame(player: Player): Promise<void> {
  const { visitor, check, controller } = player;
  await visitor.mouse.click(5, 200);
  await controller.press(MENU);
  await visitor.waitForSelector('#panel:not([hidden])');
  check(
    'Menu opens the settings at the game',
    (await focusIsOn(visitor, 'tabGame')) && (await focusedControl(visitor)) === 'tabGame',
  );
  for (const tab of TABS) {
    check(`the tab ${tab} has the focus`, await focusIsOn(visitor, `tab${tab}`));
    await checkAllCanBeReached(player, `of ${tab}`, '#panel');
    if (tab === 'Picture') {
      const dividerAt = async () => Number(await visitor.getAttribute('#play .divider', 'aria-valuenow'));
      const before = await dividerAt();
      await controller.pushRightStick(-1, 0, 500);
      check('the right stick moves the line between the pictures', (await dividerAt()) < before);
    }
    await visitor.saveShot(tab);
    if (tab !== TABS.at(-1)) await controller.press(R1);
  }
  await controller.press(UP);
  check('up from the tabs is the bar of the game', await visitor.until(() => focused().closest('.bar')));
  await controller.press(DOWN);
  check('and down leads back', await focusIsOn(visitor, 'tabSound'));
  await controller.press(R1);
  await focusIsOn(visitor, 'tabGame');
  await pressUntil(player, DOWN, async () => (await focusedControl(visitor)) === 'over');
  await controller.press(RIGHT);
  check('Leave game is beside Start over', await focusIsOn(visitor, 'leave'));
  await visitor.saveShot('leave');
  await controller.press(A);
  check(
    'it leads to the library',
    await visitor.until(() => !document.querySelector('#play.shown') && el('#go').checkVisibility()),
  );
}

async function writeIntoPhoneScreens(player: Player): Promise<void> {
  const { visitor, check, controller } = player;
  const fieldHolds = (text: string) =>
    visitor.until((text) => els('.ps-item.on input', HTMLInputElement)[0]?.value === text, text);

  await visitor.addFile(PHONE_SCREENS_JAR);
  await visitor.waitForSelector('#ask[open]');
  await controller.press(RIGHT, A);
  await visitor.waitForSelector('#ask .fit-size', { timeout: 60_000 });
  await checkAllCanBeReached(player, 'of the question for the screen size', '#ask');
  await controller.press(RIGHT, A);
  await visitor.waitForSelector('#ask', { state: 'hidden' });
  await visitor.ownFileIsChosen();
  await controller.press(A);
  await visitor.gameStarts();
  await visitor.waitForSelector('.ps .ps-row');
  await controller.press(DOWN, A);
  await visitor.waitForSelector('.ps[data-kind=form]');
  await controller.press(A);
  check(
    'A in a text field of the game shows letters',
    (await visitor.until(() => document.querySelector('.ps .typer')?.checkVisibility())) &&
      (await focusIsOn(visitor, 't')),
  );
  await controller.press(A);
  await fieldHolds('T');
  await visitor.until(() => el('.ps .typer [data-k=t]').textContent === 't');
  await controller.press(RIGHT, A);
  check('they write a capital and then small ones', await fieldHolds('Ty'));
  await visitor.saveShot('name');
  await controller.press(X);
  check('X takes one away', await fieldHolds('T'));
  await controller.press(B);
  check(
    'B puts the letters away, and the form stays as it was',
    (await visitor.until(() => !document.querySelector('.ps .typer'))) &&
      (await visitor.isVisible('.ps[data-kind=form]')) &&
      (await fieldHolds('T')),
  );
  await controller.press(DOWN);
  await fieldHolds('');
  await visitor.until(() => focused().closest('.ps-item.on'));
  await controller.press(A);
  check(
    'a field for a number shows digits alone',
    await visitor.until(() => document.querySelector('.ps .typer.number')?.checkVisibility()),
  );
  await controller.press(A);
  check('which write', await fieldHolds('5'));
  await controller.press(B, B);
  check('B then goes back in the game', await visitor.until(() => el('.ps').dataset.kind === 'list'));
}

const DEVICES: [name: string, options: VisitorOptions, height: number][] = [
  ['by controller alone', WIDE, 900],
  ['by controller on a phone', PHONE, 844],
  ['by controller on its side', { ...PHONE, viewport: { width: 844, height: 390 } }, 390],
];

export const controllerAloneParts = DEVICES.map(([name, options, height]) =>
  part(name, options, async (visitor, check, context) => {
    const controller = await FakeController.bring(visitor, context);
    const player = { visitor, check, controller };
    await visitor.openLibrary();
    const hideFocusMarks = () => visitor.mouse.click(5, height - 5);
    await hideFocusMarks();
    await useLibrary(player);
    await controller.press(A);
    check('A plays', await visitor.gameStarts());
    await useSettingsOfGame(player);
    if (options === WIDE) await writeIntoPhoneScreens(player);
  }),
);
