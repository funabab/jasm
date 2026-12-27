// The phone's own screens, played both ways: by a host that shows them itself (jm_screen, jm_act)
// and by the core, with the phone's keys and a finger.
// usage: python3 tests/emulator/class_library.py --screens .blood/screens.jar && node tests/emulator/phone-screens.ts .blood/screens.jar [OUT.png]
import fs from 'node:fs';
import path from 'node:path';
import { loadCore, Machine } from '../../web/src/emulator/machine/machine.ts';
import type { Bytes } from '../../web/src/shared/bytes.ts';
import { isPhoneScreen } from '../../web/src/emulator/player/phone-screen-state.ts';
import type { PhoneScreen, PhoneScreenItem } from '../../web/src/emulator/player/phone-screen-state.ts';
import { must } from '../../tools/lib/args.ts';
import { drawContactSheet } from '../../tools/lib/contact-sheet.ts';
const [jar, out] = process.argv.slice(2);
const here = import.meta.dirname;
const bytes = new Uint8Array(fs.readFileSync(must(jar, 'screens.jar'))).buffer;
await loadCore(fs.readFileSync(path.join(here, '../../web/bin/jasm.wasm')));
let good = 0;
let bad = 0;
const ok = (name: string, yes: boolean, what: unknown = '') => {
  if (yes) good++;
  else {
    bad++;
    console.log(`FAIL ${name} ${(typeof what === 'string' ? what : JSON.stringify(what)).slice(-600)}`);
  }
};

/** The test game and what can be done with it. */
interface Phone {
  m: Machine;
  /** All it has said. */
  readonly log: string;
  /** The phone's own screen, or null while the host has none to show. */
  readonly face: PhoneScreen | null;
  /** The same where there has to be one. */
  readonly screen: PhoneScreen;
  run(ms?: number): Phone;
  key(k: number, hold?: number): Phone;
  keys(...all: number[]): Phone;
  type(s: string): Phone;
  act(what: number, item: number, value?: number, text?: string): Phone;
  tap(x: number, y: number): Phone;
  drag(x: number, y: number, to: number): Phone;
  /** The rows of the picture that are mostly light: the item in focus. */
  lit(): [from: number, to: number];
  says(what: string): boolean;
  /** Picks a row of the main menu. */
  to(row: number): Phone;
  shot(): Bytes;
}
/** The test game at some size, with ways to use it. */
function open(can: number, width = 240, height = 320): Phone {
  const m = new Machine({ jar: bytes, width, height, now: 1.7e12, attrs: '' });
  m.hostFeatures = can;
  let now = 1.7e12;
  let log = '';
  const g: Phone = {
    m,
    get log() {
      log += m.log;
      return log;
    },
    get face() {
      const f = m.screenJson;
      if (!f) return null;
      const v: unknown = JSON.parse(f);
      if (!isPhoneScreen(v)) throw new Error(`this is no screen: ${f}`);
      return v;
    },
    get screen() {
      return must(g.face, "the phone's own screen");
    },
    run(ms = 60) {
      for (const end = now + ms; now < end;) now = Math.min(end, now + Math.max(1, m.advance(now, 20000)));
      while (m.advance(now, 20000) <= 0) now += 0.01;
      return g;
    },
    key(k, hold = 20) {
      m.key(k, true);
      g.run(hold);
      m.key(k, false);
      return g.run(20);
    },
    keys(...all) {
      for (const k of all) g.key(k);
      return g;
    },
    type(s) {
      for (const c of s) {
        m.key(c.codePointAt(0) ?? 0, 2);
        g.run(5);
      }
      return g;
    },
    act(what, item, value = 0, text) {
      m.actOnScreen({ id: g.screen.id, what, item, value, text });
      return g.run();
    },
    tap(x, y) {
      m.pointer(x, y, 0);
      g.run(20);
      m.pointer(x, y, 1);
      return g.run();
    },
    drag(x, y, to) {
      m.pointer(x, y, 0);
      for (let i = 1; i <= 8; i++) {
        g.run(10);
        m.pointer(x, y + ((to - y) * i) / 8, 2);
      }
      g.run(10);
      m.pointer(x, to, 1);
      return g.run();
    },
    lit() {
      const px = m.pixels();
      let from = -1;
      let to = -1;
      for (let y = 0; y < height; y++) {
        let n = 0;
        for (let x = 0; x < width; x++)
          if (px[(y * width + x) * 4] === 0xf2 && px[(y * width + x) * 4 + 2] === 0xf2) n++;
        if (n > width * 0.6) {
          if (from < 0) from = y;
          to = y;
        }
      }
      return [from, to];
    },
    says(what) {
      return g.log.includes(what);
    },
    to(row) {
      for (let i = 0; i < row; i++) g.key(-2);
      return g.key(-5).run();
    },
    shot: () => m.pixels(),
  };
  return g.run(500);
}
/** The items of a screen by their labels, and the place of one. */
const items = (f: PhoneScreen): Record<string, PhoneScreenItem> =>
  Object.fromEntries(must(f.items, 'the items').flatMap((i) => (i.label ? [[i.label, i]] : [])));
const at = (f: PhoneScreen, label: string) => must(f.items, 'the items').findIndex((i) => i.label === label);

// A host that shows them.
{
  const g = open(32);
  let f = g.screen;
  ok(
    'list',
    f.kind === 'list' &&
      f.title === 'Main "menu"' &&
      f.items?.[0]?.rows?.length === 14 &&
      f.items[0].rows[1]?.text === 'High score' &&
      f.commands?.join() === 'Back' &&
      f.back === 1,
    f,
  );
  const [id, w, h] = must(f.items?.[0]?.rows?.[0]?.image, 'the picture of the first row');
  const px = g.m.screenImage(id, w * h * 4);
  ok(
    'image',
    w === 16 && h === 16 && px.length === 1024 && px[2] === 0 && px[1] === 0x80 && px[0] === 0x40,
    px.slice(0, 4),
  );
  const before = g.m.screenVersion;
  g.run(500);
  ok('still', g.m.screenVersion === before);
  g.key(-2);
  ok('keys go on', g.screen.items?.[0]?.row === 1 && g.m.screenVersion !== before);
  const old = f.id;
  g.act(3, 0, 1);
  f = g.screen;
  ok('list.pick', f.kind === 'form' && f.title === 'High score' && g.says('row 1'), g.log);
  g.m.actOnScreen({ id: old, what: 3, item: 0, value: 2 });
  g.run();
  ok('stale', g.screen.id === f.id && !g.says('row 2'));
  ok(
    'form',
    f.items?.map((i) => i.kind).join() === 'text,field,field,field,choice,choice,choice,gauge,date,image,text' &&
      f.focus === 1,
    f,
  );
  const i = items(f);
  ok(
    'field',
    i.Name?.max === 12 &&
      i.Age?.rule === 2 &&
      ((i.PIN?.rule ?? 0) & 0x10000) !== 0 &&
      i.Volume?.live === 1 &&
      i.Volume?.value === 6 &&
      i.Shop?.commands?.join() === 'Buy,Gift' &&
      i.Prize?.place === 3,
    i,
  );
  g.act(2, at(f, 'Name'), 0, 'Añdá 😀 long name');
  ok('text', items(g.screen).Name?.text === 'Añdá 😀 long', items(g.screen).Name);
  g.act(2, at(f, 'Age'), 0, '4x2');
  ok('text.number', items(g.screen).Age?.text === '42');
  g.act(2, at(f, 'PIN'), 0, 'a"\\b');
  ok('text.escaped', items(g.screen).PIN?.text === 'a"\\b');
  g.act(3, at(f, 'Difficulty'), 2)
    .act(3, at(f, 'Extras'), 0)
    .act(3, at(f, 'Extras'), 1)
    .act(4, at(f, 'Extras'), 0)
    .act(3, at(f, 'Region'), 1)
    .act(5, at(f, 'Volume'), 99)
    .act(6, at(f, 'Birthday'), 86400000 * 3);
  ok(
    'changed',
    ['Name', 'Age', 'PIN', 'Difficulty', 'Extras', 'Region', 'Volume', 'Birthday'].every((n) => g.says(`changed ${n}`)),
    g.log,
  );
  g.act(1, at(f, 'Shop'), 1);
  ok('item.command', g.says('item Gift on Shop'), g.log);
  g.act(1, -1, 0);
  ok('saved', g.says('saved Añdá 😀 long/42/a"\\b/2/falsetrue/1/10/259200000'), g.log);
  g.act(3, 99, 1)
    .act(3, at(f, 'Difficulty'), -1)
    .act(3, at(f, 'Difficulty'), 1e9)
    .act(1, -1, 77)
    .act(2, 0, 0, 'x')
    .act(250, 1);
  ok('nonsense', g.screen.kind === 'form' && !g.m.fault, g.m.fault);
  g.act(1, -1, 2);
  ok('back', g.screen.kind === 'list');
  g.act(3, 0, 3);
  ok('box', g.screen.kind === 'text' && g.screen.items?.[0]?.max === 400);
  g.act(2, 0, 0, 'one\ntwo').act(1, -1, 0);
  ok('box.lines', g.says('wrote one|two'), g.log);
  g.act(1, -1, 1).act(3, 0, 2);
  f = g.screen;
  ok('alert', f.kind === 'alert' && f.text?.includes('Rule 40') === true && !f.commands, f);
  g.act(7, -1);
  ok('alert.closed', g.screen.kind === 'list');
  g.act(3, 0, 5);
  f = g.screen;
  ok('alert.gauge', f.items?.[0]?.kind === 'gauge' && f.items[0].value === 4 && f.image?.[1] === 16, f);
  g.act(7, -1).act(3, 0, 4);
  ok('canvas', g.m.screenVersion === 0 && g.face === null);
  const plain = g.shot();
  g.key(-6);
  f = g.screen;
  ok(
    'menu',
    f.kind === 'canvas' &&
      f.menu === 0 &&
      f.commands?.join() === 'Save,Help,Back' &&
      Buffer.compare(plain, g.shot()) === 0,
    f,
  );
  g.key(-2);
  ok('menu.move', g.screen.menu === 1);
  g.act(1, -1, 1);
  ok('menu.chosen', g.says('command Help on null') && g.face === null, g.log);
  g.key(-6);
  g.m.hostFeatures = 0;
  g.run(100);
  ok('unplugged', g.m.screenVersion === 0 && Buffer.compare(plain, g.shot()) !== 0);
  g.m.hostFeatures = 32;
  g.run(100);
  ok('plugged in', g.face?.menu === 0 && Buffer.compare(plain, g.shot()) === 0);
}
// A letter typed as soon as a form is there, before the core has drawn it.
for (const told of [true, false]) {
  const g = open(32);
  const first = g.screen.id;
  g.m.actOnScreen({ id: first, what: 3, item: 0, value: 1 });
  let now = 1.7e12 + 500;
  for (let i = 0; i < 1000 && g.screen.kind !== 'form'; i++) now += Math.max(0, g.m.advance(now, 50));
  const f = g.screen;
  ok('form.undrawn', f.kind === 'form' && f.focus === -1, f);
  if (told) g.m.actOnScreen({ id: f.id, what: 0, item: 1, value: 0 });
  g.type('T').run(300);
  ok('form.undrawn.typed', g.screen.items?.[1]?.text === 'T', g.screen.items?.[1]);
}
// The core, with the keys of a phone.
{
  const g = open(0);
  ok('no host', g.m.screenVersion === 0 && g.m.screenJson === '');
  g.keys(-1);
  ok('list.last', g.lit()[1] > 200, g.lit());
  g.keys(-2).to(1);
  g.keys(50, 50);
  g.run(1100);
  g.keys(50, 50, 50);
  g.run(1100);
  g.keys(53);
  g.run(1100); // B c j
  g.key(54, 600);
  g.keys(48);
  g.run(1100);
  g.keys(55, -3); // 6, a space, p rubbed out
  g.keys(35, 35, 35, 56); // Abc, abc, ABC, 123
  g.keys(-2, 52, 53, 42, -2, 35, 50);
  g.keys(-6).key(-5).run();
  ok('letters', g.says('saved Bcj6 8/45-/A/'), g.log);
  g.keys(-7);
  ok('back', g.lit()[0] > 0);
}
{
  const g = open(0);
  g.to(1).type('Zoë 2').key(-8).key(-2).type('7a').key(-6).key(-5).run();
  ok('typed', g.says('saved Zoë /7//'), g.log);
  g.keys(-2, -2);
  const was = g.shot();
  for (let i = 0; i < 14; i++) g.key(-2);
  g.key(-5);
  ok('form.end', g.says('item Buy on Shop') && Buffer.compare(was, g.shot()) !== 0, g.log);
}
{
  // Date and gauge by the arrows.
  const g = open(0);
  g.to(1);
  for (let i = 0; i < 30 && !g.says('changed Birthday'); i++) g.keys(-2, -4);
  g.key(-6).key(-5).run();
  ok('arrows', /saved .*\/1[67]\d{11}/.test(g.log), g.log);
}
{
  // A finger: dragging moves, a tap picks what is under it.
  const g = open(0);
  const top = g.lit()[0];
  ok('lit', top > 0, g.lit());
  g.drag(120, 250, 60);
  ok('drag', !g.says('row') && g.lit()[0] < top, g.lit());
  g.drag(120, 60, 300).tap(120, top + 40);
  ok('tap', g.says('row 1'), g.log);
  let seen = false;
  g.drag(120, 280, 200);
  for (let y = 60; y < 290 && !seen; y += 6) {
    g.tap(60, y);
    g.key(-6).key(-5).run();
    seen = /\/2\/falsefalse/.test(g.log);
  }
  ok('tap.row', seen, g.log);
}
for (const [row, name] of [
  [2, 'alert'],
  [3, 'box'],
] as const) {
  const g = open(0, 176, 208);
  g.to(row);
  if (name === 'box') g.type('A long letter that does not fit on one screen. '.repeat(8));
  const a = g.shot();
  g.keys(...(name === 'box' ? [-1, -1] : [-2, -2]));
  ok(`${name}.scroll`, Buffer.compare(a, g.shot()) !== 0);
}
if (out) {
  const shots: Bytes[] = [];
  const size = [240, 320] as const;
  const add = (row: number, then: (g: Phone) => void = () => {}) => {
    const g = open(0, ...size);
    if (row) g.to(row);
    then(g);
    shots.push(g.shot());
  };
  add(0);
  add(1, (g) => g.keys(50, 50));
  add(1, (g) => {
    for (let i = 0; i < 9; i++) g.key(-2);
  });
  add(2);
  add(3, (g) => g.keys(52, 52, 53, 53, 53));
  add(4, (g) => g.key(-6));
  add(5);
  fs.writeFileSync(out, drawContactSheet(shots, size, { columns: 7, step: 1 }));
}
console.log(`${good} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
