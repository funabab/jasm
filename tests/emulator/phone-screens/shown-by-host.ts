import { must } from '../../../tools/lib/args.ts';
import { PhoneScreenEvent, TEXT_IS_SECRET, TextRule } from '../../../web/src/emulator/player/phone-screen-state.ts';
import type { Check } from '../../lib/checklist.ts';
import { ROWS_OF_MENU, ScreensPhone } from './screens-phone.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
const FORM_COMMANDS = { save: 0, help: 1, back: 2 };
const TEXT_BOX_COMMANDS = { save: 0, back: 1 };
const CANVAS_COMMANDS = { save: 0, help: 1, back: 2 };
const SHOP_COMMANDS = { buy: 0, gift: 1 };

export function checkScreensShownByHost(jar: ArrayBuffer, check: Check): void {
  checkMenuAndForm(jar, check);
  checkTextBoxAndAlerts(jar, check);
  checkMenuOfCanvas(jar, check);
  checkFormBeforeItIsDrawn(jar, check);
}

function checkMenuAndForm(jar: ArrayBuffer, check: Check): void {
  const phone = ScreensPhone.withHost(jar);
  const menu = phone.screen;
  const rows = menu.items?.[0]?.rows ?? [];
  check(
    'the host is told the title, rows and commands of a list',
    menu.kind === 'list' &&
      menu.title === 'Main "menu"' &&
      rows.length === 14 &&
      rows[1]?.text === 'High score' &&
      menu.commands?.join() === 'Back' &&
      menu.back === 1,
    menu,
  );
  const [imageId, width, height] = must(rows[0]?.image, 'the picture of the first row');
  const image = phone.machine.screenImage(imageId, width * height * 4);
  const [blue, green, red] = image;
  check(
    'and gets its pictures',
    width === 16 && height === 16 && image.length === 1024 && blue === 0x40 && green === 0x80 && red === 0,
    [width, height, blue, green, red],
  );
  const version = phone.machine.screenVersion;
  phone.run(500);
  check('a screen that stays as it is keeps its version', phone.machine.screenVersion === version);
  phone.pressKeys('down');
  check(
    'the keys of the phone work beside the host',
    phone.screen.items?.[0]?.row === 1 && phone.machine.screenVersion !== version,
  );
  phone.pickRowOfMenu(ROWS_OF_MENU.form);
  const form = phone.screen;
  check(
    'a row that is picked opens its form',
    form.kind === 'form' && form.title === 'High score' && phone.hasSaid('row 1'),
    phone.log,
  );
  phone.machine.actOnScreen({ id: menu.id, what: PhoneScreenEvent.pick, item: 0, value: ROWS_OF_MENU.alert });
  phone.run(60);
  check(
    'what comes late for a screen that is gone does nothing',
    phone.screen.id === form.id && !phone.hasSaid('row 2'),
  );
  check(
    'the host is told every item of a form, and which has the focus',
    form.items?.map(({ kind }) => kind).join() ===
      'text,field,field,field,choice,choice,choice,gauge,date,image,text' && form.focus === 1,
    form,
  );
  const secretRule = phone.item('PIN').rule ?? 0;
  check(
    'with their limits, rules, values and commands',
    phone.item('Name').max === 12 &&
      phone.item('Age').rule === TextRule.numeric &&
      (secretRule & TEXT_IS_SECRET) !== 0 &&
      phone.item('Volume').live === 1 &&
      phone.item('Volume').value === 6 &&
      phone.item('Shop').commands?.join() === 'Buy,Gift' &&
      phone.item('Prize').place === 3,
    form.items,
  );
  fillInForm(phone, check);
}

function fillInForm(phone: ScreensPhone, check: Check): void {
  phone.changeItem('Name', 'text', 0, 'Añdá 😀 long name');
  check(
    'a text is cut at its limit, not within a sign',
    phone.item('Name').text === 'Añdá 😀 long',
    phone.item('Name'),
  );
  phone.changeItem('Age', 'text', 0, '4x2');
  check('a number takes only digits', phone.item('Age').text === '42');
  phone.changeItem('PIN', 'text', 0, 'a"\\b');
  check('quotes and backslashes come through', phone.item('PIN').text === 'a"\\b');
  phone.changeItem('Difficulty', 'pick', 2);
  phone.changeItem('Extras', 'pick', 0);
  phone.changeItem('Extras', 'pick', 1);
  phone.changeItem('Extras', 'unpick', 0);
  phone.changeItem('Region', 'pick', 1);
  phone.changeItem('Volume', 'gauge', 99);
  phone.changeItem('Birthday', 'date', 3 * DAY_MS);
  check(
    'the game hears of every change',
    ['Name', 'Age', 'PIN', 'Difficulty', 'Extras', 'Region', 'Volume', 'Birthday'].every((label) =>
      phone.hasSaid(`changed ${label}`),
    ),
    phone.log,
  );
  phone.changeItem('Shop', 'command', SHOP_COMMANDS.gift);
  check('a command of an item reaches the game', phone.hasSaid('item Gift on Shop'), phone.log);
  phone.chooseCommand(FORM_COMMANDS.save);
  check(
    'the game has what was filled in',
    phone.hasSaid(`saved Añdá 😀 long/42/a"\\b/2/falsetrue/1/10/${3 * DAY_MS}`),
    phone.log,
  );
  phone.sendEvent(PhoneScreenEvent.pick, 99, 1);
  phone.changeItem('Difficulty', 'pick', -1);
  phone.changeItem('Difficulty', 'pick', 1e9);
  phone.chooseCommand(77);
  phone.sendEvent(PhoneScreenEvent.text, 0, 0, 'x');
  phone.sendEvent(250, 1);
  check(
    'nonsense from the host does no harm',
    phone.screen.kind === 'form' && !phone.machine.fault,
    phone.machine.fault,
  );
  phone.chooseCommand(FORM_COMMANDS.back);
  check('Back leads back', phone.screen.kind === 'list');
}

function checkTextBoxAndAlerts(jar: ArrayBuffer, check: Check): void {
  const phone = ScreensPhone.withHost(jar);
  phone.pickRowOfMenu(ROWS_OF_MENU.textBox);
  check('a text box has its limit', phone.screen.kind === 'text' && phone.screen.items?.[0]?.max === 400);
  phone.sendEvent(PhoneScreenEvent.text, 0, 0, 'one\ntwo');
  phone.chooseCommand(TEXT_BOX_COMMANDS.save);
  check('and keeps lines', phone.hasSaid('wrote one|two'), phone.log);
  phone.chooseCommand(TEXT_BOX_COMMANDS.back);

  phone.pickRowOfMenu(ROWS_OF_MENU.alert);
  const alert = phone.screen;
  check(
    'an alert has all of its text',
    alert.kind === 'alert' && alert.text?.includes('Rule 40') === true && !alert.commands,
    alert,
  );
  phone.sendEvent(PhoneScreenEvent.close, -1);
  check('and can be closed', phone.screen.kind === 'list');
  phone.pickRowOfMenu(ROWS_OF_MENU.loading);
  const loading = phone.screen;
  check(
    'an alert may have a gauge and a picture',
    loading.items?.[0]?.kind === 'gauge' && loading.items[0].value === 4 && loading.image?.[1] === 16,
    loading,
  );
}

function checkMenuOfCanvas(jar: ArrayBuffer, check: Check): void {
  const phone = ScreensPhone.withHost(jar);
  phone.pickRowOfMenu(ROWS_OF_MENU.canvas);
  check(
    'a screen the game draws itself is not for the host',
    phone.machine.screenVersion === 0 && phone.shownScreen === null,
  );
  const picture = phone.picture();
  const looksAsBefore = () => Buffer.compare(picture, phone.picture()) === 0;
  phone.pressKeys('softl');
  const menu = phone.screen;
  check(
    'its menu is, and the core draws none',
    menu.kind === 'canvas' && menu.menu === 0 && menu.commands?.join() === 'Save,Help,Back' && looksAsBefore(),
    menu,
  );
  phone.pressKeys('down');
  check('the keys move in the menu', phone.screen.menu === 1);
  phone.chooseCommand(CANVAS_COMMANDS.help);
  check(
    'what is chosen there reaches the game, and the menu is gone',
    phone.hasSaid('command Help on null') && phone.shownScreen === null,
    phone.log,
  );
  phone.pressKeys('softl');
  phone.setHostShowsScreens(false);
  check('the core draws the menu when the host stops', phone.machine.screenVersion === 0 && !looksAsBefore());
  phone.setHostShowsScreens(true);
  check('and leaves it to the host again', phone.shownScreen?.menu === 0 && looksAsBefore());
}

function checkFormBeforeItIsDrawn(jar: ArrayBuffer, check: Check): void {
  for (const hostMovesFocus of [true, false]) {
    const phone = ScreensPhone.withHost(jar);
    const { machine } = phone;
    machine.actOnScreen({ id: phone.screen.id, what: PhoneScreenEvent.pick, item: 0, value: ROWS_OF_MENU.form });
    for (let i = 0; i < 1000 && phone.screen.kind !== 'form'; i++)
      phone.clockMs += Math.max(0, machine.advance(phone.clockMs, 50));
    const form = phone.screen;
    check('a form can be there before the core has drawn it', form.kind === 'form' && form.focus === -1, form);
    if (hostMovesFocus) machine.actOnScreen({ id: form.id, what: PhoneScreenEvent.focus, item: 1, value: 0 });
    phone.type('T');
    phone.run(300);
    check(
      `a letter that is typed then is not lost${hostMovesFocus ? '' : ', even without a focus'}`,
      phone.item('Name').text === 'T',
      phone.item('Name'),
    );
  }
}
