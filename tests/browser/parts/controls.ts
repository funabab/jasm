import { WIDE } from '../browsers.ts';
import { BUTTON, FakeController } from '../fake-controller.ts';
import { part } from '../runner.ts';
import { eventually } from '../visitor.ts';

const LEFT_SOFT_KEY = 'keyboardsoftl';
const { A, B, X, UP, DOWN, LEFT } = BUTTON;

export const controlsParts = [
  part('dialog', WIDE, async (visitor, check, context) => {
    const controller = await FakeController.bring(visitor, context);
    const choose = (field: string) => visitor.click(`#panel [data-f="${field}"]`);
    const valueOf = (field: string) => visitor.textContent(`#panel [data-f="${field}"]`);
    const becomes = (field: string, value: string | null) =>
      visitor.until(({ field, value }) => document.querySelector(`#panel [data-f="${field}"]`)?.textContent === value, {
        field,
        value,
      });
    const dialogCloses = () => visitor.until(() => !el('#ask', HTMLDialogElement).open);
    const dialogOpens = () => visitor.waitForSelector('#ask[open]');
    const focusIsOn = (name: string) =>
      eventually(() => visitor.evaluate((name) => [focused().dataset.job, focused().dataset.f].includes(name), name));
    const marksOn = (key: string) =>
      visitor.evaluate((key) => els(`#play [data-key="${key}"] .pm`, Element).length, key);
    const askedToReplace = () => visitor.waitForSelector('#ask h2:has-text("Use 5")');

    await visitor.openGame('zuma');
    await visitor.openSettings('Controls');
    await choose('boardkeyboard');
    const before = await valueOf(LEFT_SOFT_KEY);
    await choose(LEFT_SOFT_KEY);
    await dialogOpens();
    await visitor.saveShot('key');
    check(
      'changing a key opens a small dialog, and the settings do not move',
      /Press a key for Left soft key/.test(await visitor.textOf('#ask')) &&
        (await visitor.evaluate(
          () =>
            el('#ask').getBoundingClientRect().height < 400 && el('#panel .bind').getBoundingClientRect().height < 60,
        )),
    );
    await visitor.keyboard.press('Escape');
    check(
      'Escape closes it, and the settings stay open with the key as it was',
      (await dialogCloses()) &&
        (await visitor.settingsAreOpen()) &&
        (await valueOf(LEFT_SOFT_KEY)) === before &&
        (await focusIsOn(LEFT_SOFT_KEY)),
    );
    await choose(LEFT_SOFT_KEY);
    await visitor.click('#ask >> text=Cancel');
    check('Cancel does the same', (await dialogCloses()) && (await valueOf(LEFT_SOFT_KEY)) === before);
    await choose(LEFT_SOFT_KEY);
    await visitor.keyboard.press('KeyZ');
    check('a key that is pressed takes the place', await becomes(LEFT_SOFT_KEY, 'Z'));
    await choose(LEFT_SOFT_KEY);
    await visitor.keyboard.press('Tab');
    check('so does Tab', await becomes(LEFT_SOFT_KEY, 'Tab'));

    await choose(LEFT_SOFT_KEY);
    await visitor.keyboard.press('Digit5');
    await askedToReplace();
    await visitor.saveShot('taken');
    await visitor.keyboard.press('Enter');
    check(
      'for a key that has a job the dialog asks, and Enter alone changes nothing',
      (await dialogCloses()) && (await valueOf(LEFT_SOFT_KEY)) === 'Tab',
    );
    await choose(LEFT_SOFT_KEY);
    await visitor.keyboard.press('Digit5');
    await askedToReplace();
    await visitor.confirm();
    check(
      'once confirmed, the key moves',
      (await becomes(LEFT_SOFT_KEY, '5')) && !/(^|, )5/.test((await valueOf('keyboard5')) ?? ''),
    );
    await choose(LEFT_SOFT_KEY);
    await visitor.click('#ask >> text=Clear');
    check('Clear leaves none', await becomes(LEFT_SOFT_KEY, 'None'));

    await choose('boardpad');
    check(
      'a controller has a drawing and a row for each button',
      (await visitor.isVisible('.pad-drawing')) && (await visitor.locator('.pad-rows button').count()) === 15,
    );
    await visitor.saveShot('pad');
    await controller.press(X);
    check('a button leads to its row', await focusIsOn('padb2'));
    await controller.press(DOWN);
    check('down from it is the row below', await focusIsOn('padb4'));
    await controller.press(UP, A);
    await dialogOpens();
    await visitor.saveShot('button');
    check('the dialog begins at the key the button works', await focusIsOn('star'));
    await controller.press(B);
    check('B leaves it as it was', (await dialogCloses()) && (await becomes('padb2', '*')));
    await controller.press(A);
    await dialogOpens();
    await focusIsOn('star');
    await controller.press(UP, UP, UP, UP, UP, LEFT, UP);
    check('its keys lie as on a phone', await focusIsOn('softl'));
    await controller.press(A);
    check(
      'A takes one, and the keypad shows it',
      (await dialogCloses()) &&
        (await becomes('padb2', 'Left soft key')) &&
        (await focusIsOn('padb2')) &&
        (await marksOn('star')) === 0 &&
        (await marksOn('softl')) === 2,
    );
    await choose('padr');
    await visitor.click('#ask [data-job=arrows]');
    check('a stick is changed as one', (await becomes('padr', 'Arrows')) && (await marksOn('2')) === 0);
    await choose('reset');
    await visitor.confirm();
    check('the controls can be reset', (await becomes('padb2', '*')) && (await marksOn('2')) === 1);
    await choose('boardkeyboard');
    check('the keyboard with them', await becomes(LEFT_SOFT_KEY, before));

    await visitor.openSettings('Saves');
    await visitor.click('[data-f=keep]');
    await visitor.waitForSelector('.moments .moment');
    await visitor.click('.moments >> text=Delete');
    await dialogOpens();
    await visitor.saveShot('delete');
    await controller.press(B);
    check(
      'B does not delete a saved moment',
      (await dialogCloses()) && (await visitor.locator('.moments .moment').count()) === 1,
    );
    await visitor.click('.moments >> text=Delete');
    await visitor.confirm();
    check('Delete does', await visitor.until(() => !document.querySelector('.moments .moment')));

    await visitor.openSettings('Game');
    await choose('over');
    let question = '';
    const startsAgain = await visitor.startsAgainAfter(async () => {
      question = await visitor.confirm();
    });
    check('starting over is asked first', startsAgain && question.includes('Start over'));
    await visitor.openSettings('Game');
    check(
      'Automatic names the size it means',
      /Automatic, \d+ × \d+/.test(await visitor.textOf('#panel [data-f=screen] option')),
    );
    await visitor.selectOption('#panel [data-f=screen]', '176x182');
    check(
      'another size waits for its button',
      (await visitor.isVisible('[data-f=resize]')) && !(await visitor.isVisible('#ask')),
    );
    await visitor.locator('.sized', { hasText: 'Screen size' }).scrollIntoViewIfNeeded();
    await visitor.saveShot('screen');
    await choose('resize');
    await visitor.confirm();
    check(
      'and is kept',
      await visitor.until(
        () => document.querySelector<HTMLSelectElement>('#panel [data-f=screen]')?.value === '176x182',
      ),
    );
  }),
];
