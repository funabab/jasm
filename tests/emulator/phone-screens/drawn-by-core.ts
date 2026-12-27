import { KEY_CODES } from '../../../web/src/emulator/player/keys.ts';
import type { PhoneKey } from '../../../web/src/emulator/player/keys.ts';
import type { Check } from '../../lib/checklist.ts';
import { ROWS_OF_MENU, ScreensPhone } from './screens-phone.ts';

const ERASE = -8;
const LETTER_IS_FIXED_AFTER_MS = 1100;
const LONG_PRESS_MS = 600;
const SMALL_SCREEN = { width: 176, height: 208 };

export function checkScreensDrawnByCore(jar: ArrayBuffer, check: Check): void {
  checkNumberKeys(jar, check);
  checkKeyboard(jar, check);
  checkArrows(jar, check);
  checkFinger(jar, check);
  checkScrolling(jar, check);
}

const chooseFirstCommand = (phone: ScreensPhone) => {
  phone.pressKeys('softl', 'fire');
  phone.run(60);
};

function checkNumberKeys(jar: ArrayBuffer, check: Check): void {
  const phone = new ScreensPhone(jar);
  const tapLetter = (...keys: PhoneKey[]) => {
    phone.pressKeys(...keys);
    phone.run(LETTER_IS_FIXED_AFTER_MS);
  };
  check(
    'without a host the core draws the screens itself',
    phone.machine.screenVersion === 0 && phone.shownScreen === null,
  );
  phone.pressKeys('up');
  check('up from the first row leads to the last', phone.linesOfFocus().bottom > 200, phone.linesOfFocus());
  phone.pressKeys('down');
  phone.openFromMenu(ROWS_OF_MENU.form);

  tapLetter('2', '2');
  tapLetter('2', '2', '2');
  tapLetter('5');
  phone.press(KEY_CODES['6'], LONG_PRESS_MS);
  tapLetter('0');
  phone.pressKeys('7', 'left');
  const fromCapitalsToDigits: PhoneKey[] = ['hash', 'hash', 'hash'];
  phone.pressKeys(...fromCapitalsToDigits, '8');
  phone.pressKeys('down', '4', '5', 'star');
  phone.pressKeys('down', 'hash', '2');
  chooseFirstCommand(phone);
  check(
    'the number keys write letters, digits, spaces and a sign, and erase',
    phone.hasSaid('saved Bcj6 8/45-/A/'),
    phone.log,
  );
  phone.pressKeys('softr');
  check('the right soft key leads back to the list', phone.linesOfFocus().top > 0);
}

function checkKeyboard(jar: ArrayBuffer, check: Check): void {
  const phone = new ScreensPhone(jar);
  phone.openFromMenu(ROWS_OF_MENU.form);
  phone.type('Zoë 2');
  phone.press(ERASE);
  phone.pressKeys('down');
  phone.type('7a');
  chooseFirstCommand(phone);
  check('a real keyboard writes, and a number field takes no letter', phone.hasSaid('saved Zoë /7//'), phone.log);
  phone.pressKeys('down', 'down');
  const picture = phone.picture();
  for (let i = 0; i < 14; i++) phone.pressKeys('down');
  phone.pressKeys('fire');
  check(
    'down leads to the last item of a long form, and Fire uses it',
    phone.hasSaid('item Buy on Shop') && Buffer.compare(picture, phone.picture()) !== 0,
    phone.log,
  );
}

function checkArrows(jar: ArrayBuffer, check: Check): void {
  const phone = new ScreensPhone(jar);
  phone.openFromMenu(ROWS_OF_MENU.form);
  for (let i = 0; i < 30 && !phone.hasSaid('changed Birthday'); i++) phone.pressKeys('down', 'right');
  chooseFirstCommand(phone);
  const hasDateOfThePhone = /saved .*\/1[67]\d{11}/.test(phone.log);
  check('left and right change a date', hasDateOfThePhone, phone.log);
}

function checkFinger(jar: ArrayBuffer, check: Check): void {
  const phone = new ScreensPhone(jar);
  const { top } = phone.linesOfFocus();
  check('the item with the focus is lit', top > 0);
  phone.drag(120, 250, 60);
  check(
    'a finger drags the list and picks nothing',
    !phone.hasSaid('row') && phone.linesOfFocus().top < top,
    phone.linesOfFocus(),
  );
  phone.drag(120, 60, 300);
  phone.tap(120, top + 40);
  check('a tap picks the row under it', phone.hasSaid('row 1'), phone.log);
  phone.drag(120, 280, 200);
  const hasChosenHard = () => /\/2\/falsefalse/.test(phone.log);
  for (let y = 60; y < 290 && !hasChosenHard(); y += 6) {
    phone.tap(60, y);
    chooseFirstCommand(phone);
  }
  check('and a choice in a form', hasChosenHard(), phone.log);
}

function checkScrolling(jar: ArrayBuffer, check: Check): void {
  const alert = new ScreensPhone(jar, SMALL_SCREEN);
  alert.openFromMenu(ROWS_OF_MENU.alert);
  const firstPage = alert.picture();
  alert.pressKeys('down', 'down');
  check('a long alert can be scrolled', Buffer.compare(firstPage, alert.picture()) !== 0);

  const letter = new ScreensPhone(jar, SMALL_SCREEN);
  letter.openFromMenu(ROWS_OF_MENU.textBox);
  letter.type('A long letter that does not fit on one screen. '.repeat(8));
  const lastPage = letter.picture();
  letter.pressKeys('up', 'up');
  check('and a long text', Buffer.compare(lastPage, letter.picture()) !== 0);
}
