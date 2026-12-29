import { Args, must } from '../../tools/lib/args.ts';
import { inRoot } from '../../tools/lib/paths.ts';
import { loadedCore } from '../../web/src/emulator/machine/machine.ts';
import { KEY_CODES } from '../../web/src/emulator/player/keys.ts';
import { hasLetterTable } from '../../web/src/emulator/player/letter-table.ts';
import { LetterTyping } from '../../web/src/emulator/player/letter-typing.ts';
import { LetterWriter, runToEnd } from '../../web/src/emulator/player/letter-writer.ts';
import { Checklist } from '../lib/checklist.ts';
import { loadEmulator, readJar, TestPhone } from '../lib/test-phone.ts';

const USAGE = `usage: python3 tests/emulator/class_library.py --letters .blood/letters.jar
       node tests/emulator/text-entry.ts .blood/letters.jar
Types into the name entry that tests/games/Letters.java draws itself: that it is found, found only there, and that the
game gets what was typed, whether its keys start with the letter or with the digit.`;

interface NameEntry {
  name: string;
  menuKey: number;
  pressesBeforeLetter: number;
  eraseKey: number;
  asTheGameWritesIt: (text: string) => string;
}

const NAME_ENTRIES: NameEntry[] = [
  {
    name: 'letter first',
    menuKey: KEY_CODES['1'],
    pressesBeforeLetter: 0,
    eraseKey: KEY_CODES.hash,
    asTheGameWritesIt: (text) => text.toUpperCase(),
  },
  {
    name: 'digit first',
    menuKey: KEY_CODES['2'],
    pressesBeforeLetter: 1,
    eraseKey: -8,
    asTheGameWritesIt: (text) => text.toLowerCase(),
  },
];
const OFFSETS_TO_THE_FRAMES_MS = [0, 37, 71];
const HOLD_MS = 120;
const REST_MS = 300;

class LettersPhone extends TestPhone {
  readonly typing = new LetterTyping(must(loadedCore(), 'the emulator'));
  readonly writer = new LetterWriter();

  constructor(jar: ArrayBuffer) {
    super(jar);
    this.run(1500);
  }

  asksForLetters(): boolean {
    const takesLetters = runToEnd(this.typing.look(this.machine.snapshot(), this.clockMs));
    this.writer.habits = this.typing.habits;
    return takesLetters;
  }

  write(text: string): void {
    for (const letter of text) this.clockMs = this.writer.type(this.machine, this.clockMs, letter);
    this.run(50);
  }

  lastNameInLog(): string {
    const names = this.log.split('\n').filter((line) => /^(name|done)/.test(line));
    return names.at(-1)?.trim() ?? '';
  }

  close(): void {
    this.machine.close();
  }
}

const [jarFile = ''] = new Args(USAGE).expectRest(1, 1);
const letters = readJar(jarFile);
const redRoute = readJar(inRoot('web/demo/red-route.jar'));
const checklist = new Checklist();
const { check } = checklist;
await loadEmulator();

function checkNameEntry({ name, menuKey, asTheGameWritesIt, ...expected }: NameEntry, offsetMs: number): void {
  const phone = new LettersPhone(letters);
  const gameHas = (whatHolds: string, text: string) =>
    check(`${name}: ${whatHolds}`, phone.lastNameInLog() === text, phone.lastNameInLog());
  check(`${name}: the menu asks for no letters`, !phone.asksForLetters());
  phone.press(menuKey, HOLD_MS, REST_MS);
  phone.run(1000 + offsetMs);

  const nameBefore = phone.lastNameInLog();
  const pictureBefore = Buffer.from(phone.picture());
  check(`${name}: the name entry is found, ${offsetMs} ms off the frames`, phone.asksForLetters());
  check(
    `${name}: the game notices nothing of it`,
    phone.lastNameInLog() === nameBefore && pictureBefore.equals(Buffer.from(phone.picture())),
  );
  const { pressesBeforeLetter, eraseKey } = phone.typing;
  check(
    `${name}: it is known how to write and erase`,
    pressesBeforeLetter === expected.pressesBeforeLetter && eraseKey === expected.eraseKey,
    { pressesBeforeLetter, eraseKey },
  );

  phone.write('Abba');
  gameHas('letters of one key come one after the other', `name ${asTheGameWritesIt('Abba')}`);
  phone.write('\b\bsz');
  gameHas('letters are erased, and some need four presses', `name ${asTheGameWritesIt('Absz')}`);
  phone.write(' 07!');
  gameHas('a space and digits come, and nothing for a sign', `name ${asTheGameWritesIt('Absz 07')}`);
  phone.write('q');
  phone.run(3000);
  check(`${name}: a name that is full is still asked for`, phone.asksForLetters());
  phone.press(KEY_CODES.fire, HOLD_MS, REST_MS);
  phone.run(1000);
  gameHas('the name is done', `done ${asTheGameWritesIt('Absz 07q')}`);
  check(`${name}: then no letters are asked for`, !phone.asksForLetters());
  phone.close();
}

check('a game with letters on its keys is known by its files', await hasLetterTable(letters));
check('and one without them', !(await hasLetterTable(redRoute)));
const phoneWithRedRoute = new LettersPhone(redRoute);
check('a game without a name entry asks for no letters', !phoneWithRedRoute.asksForLetters());
phoneWithRedRoute.close();
for (const nameEntry of NAME_ENTRIES)
  for (const offsetMs of OFFSETS_TO_THE_FRAMES_MS) checkNameEntry(nameEntry, offsetMs);
checklist.printSummary();
process.exit(checklist.hasFailures ? 1 : 0);
