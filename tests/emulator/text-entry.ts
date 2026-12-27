// Typing into a game's own name entry (web/src/emulator/player/letter-typing.ts): that it is found, that it is found only
// there, and that what is typed is what the game gets, for a game that starts with the letter and
// one that starts with the digit.
// usage: python3 tests/emulator/class_library.py --letters .blood/letters.jar && node tests/emulator/text-entry.ts .blood/letters.jar
import fs from 'node:fs';
import path from 'node:path';
import { loadCore, Machine } from '../../web/src/emulator/machine/machine.ts';
import { hasLetterTable } from '../../web/src/emulator/player/letter-table.ts';
import { LetterTyping, runToEnd } from '../../web/src/emulator/player/letter-typing.ts';
import { must } from '../../tools/lib/args.ts';
const here = import.meta.dirname;
/** The bytes of a JAR, as a machine takes them. */
const read = (file: string) => new Uint8Array(fs.readFileSync(file)).buffer;
const bytes = read(must(process.argv[2], 'letters.jar'));
const other = read(path.join(here, '../../web/demo/red-route.jar'));
await loadCore(fs.readFileSync(path.join(here, '../../web/bin/jasm.wasm')));
let good = 0;
let bad = 0;
const ok = (name: string, yes: boolean, what: unknown = '') => {
  if (yes) good++;
  else {
    bad++;
    console.log(`FAIL ${name} ${JSON.stringify(what).slice(0, 300)}`);
  }
};

ok('a game with letters on its keys is known by its files', await hasLetterTable(bytes));
ok('and one without', !(await hasLetterTable(other)));
const NOW = 1.7e12;
/** A game at play, the time on its phone, and what it has said so far. */
interface Playing {
  m: Machine;
  clock: number;
  log: string;
  run(ms: number): Playing;
  key(k: number): Playing;
  /** The last it said of the name. */
  name(): string;
}
function open(jar: ArrayBuffer): Playing {
  const m = new Machine({ jar, width: 240, height: 320, now: NOW, attrs: '' });
  const g: Playing = {
    m,
    clock: NOW,
    log: '',
    run(ms) {
      for (const end = g.clock + ms; g.clock < end;)
        g.clock = Math.min(end, g.clock + Math.max(1, m.advance(g.clock, 20000)));
      return g;
    },
    key(k) {
      m.key(k, 1);
      g.run(120);
      m.key(k, 0);
      return g.run(300);
    },
    name() {
      g.log += m.log;
      return (
        g.log
          .split('\n')
          .filter((l) => /^(name|done)/.test(l))
          .at(-1)
          ?.trim() ?? ''
      );
    },
  };
  return g.run(1500);
}
{
  const g = open(other);
  const L = new LetterTyping();
  ok('nothing to type in Red Route', !runToEnd(L.look(g.m, g.clock)));
  L.close();
}
for (const [way, key, lead, eraser, cased] of [
  ['letter first', 49, 0, 35, (s: string) => s.toUpperCase()],
  ['digit first', 50, 1, -8, (s: string) => s.toLowerCase()],
] as const)
  for (const late of [0, 37, 71]) {
    const g = open(bytes);
    const L = new LetterTyping();
    const look = () => runToEnd(L.look(g.m, g.clock));
    const type = (s: string) => {
      for (const c of s) g.clock = L.type(g.m, g.clock, c);
      g.run(50);
    };
    ok(`${way}: not in the menu`, !look());
    g.key(key).run(1000 + late);
    const before = g.name();
    const picture = Buffer.from(g.m.pixels());
    ok(`${way}: found`, look());
    ok(`${way}: the game notices nothing`, g.name() === before && picture.equals(Buffer.from(g.m.pixels())));
    ok(`${way}: how to type`, L.pressesBeforeLetter === lead && L.eraseKey === eraser, [
      L.pressesBeforeLetter,
      L.eraseKey,
      L.sameKeyWaitMs,
      L.otherKeyWaitMs,
    ]);
    type('Abba');
    ok(`${way}: letters of one key`, g.name() === 'name ' + cased('Abba'), g.name());
    type('\b\bsz');
    ok(`${way}: erased, and four presses`, g.name() === 'name ' + cased('Absz'), g.name());
    type(' 07!');
    ok(`${way}: space and digits, and no key for a sign`, g.name() === 'name ' + cased('Absz 07'), g.name());
    type('q');
    g.run(3000);
    ok(`${way}: a full name is still one`, look());
    g.key(-5).run(1000);
    ok(`${way}: the name is done`, g.name() === 'done ' + cased('Absz 07q'), g.name());
    ok(`${way}: off again`, !look());
    L.close();
    g.m.close();
  }
console.log(`${good} of ${good + bad} good`);
process.exit(bad ? 1 : 0);
