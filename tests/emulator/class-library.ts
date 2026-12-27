import fs from 'node:fs';
import { Args, must } from '../../tools/lib/args.ts';
import { loadCore, Machine } from '../../web/src/emulator/machine/machine.ts';
import { readJar } from '../lib/test-phone.ts';

const USAGE = `usage: node tests/emulator/class-library.ts EMULATOR.wasm CHECKS.jar ATTRIBUTES.jad [all]
Plays tests/games/Checks.java in a browser build, with a host that offers nothing; class_library.py runs it. With
\`all\` everything goes through the translator. Prints the lines of the game, and what else went wrong.`;
const START_MS = 1.7e12;
const PLAYED_MS = 6000;
const STEP_MS = 5;
const PUT_ASIDE_AT_MS = 1500;
const BACK_AT_MS = 2500;
const MOST_CALLS_IN_A_STEP = 12;
const FEWEST_TRANSLATED = 100;

const [wasm = '', jar = '', attributes = '', translation] = new Args(USAGE).expectRest(3, 4);
await loadCore(fs.readFileSync(wasm));
const translatesEverything = translation === 'all';
Machine.translation = translatesEverything ? 'all' : false;
const machine = new Machine({
  jar: readJar(jar),
  width: 64,
  height: 64,
  now: START_MS,
  attrs: fs.readFileSync(attributes, 'utf8'),
});
for (let ms = 0; ms < PLAYED_MS && !machine.hasEnded && !machine.fault; ms += STEP_MS) {
  if (ms === PUT_ASIDE_AT_MS) machine.isAside = true;
  if (ms === BACK_AT_MS) machine.isAside = false;
  for (let i = 0; i < MOST_CALLS_IN_A_STEP; i++) if (machine.advance(START_MS + ms, 20_000) > 0) break;
}
console.log(machine.log);
if (machine.fault) console.log(`fault: ${machine.fault}`);
if (translatesEverything) {
  const { translated, refused } = must(machine.translator, 'the translator');
  const isUsed = translated > FEWEST_TRANSLATED && !refused;
  console.log(isUsed ? 'ok jit.used' : `FAIL jit.used ${translated} translated, ${refused} refused`);
}
