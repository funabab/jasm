// The self-test MIDlet in the browser build, with a host that offers nothing: what that build
// leaves out has to fail for a game the way it fails in a build that has it and no host to help.
// usage: node tests/emulator/class-library.ts web/bin/jasm.wasm CHECKS.jar ATTRS.jad [all]     (tests/emulator/class_library.py runs it)
// With `all` everything goes through the translator of web/src/emulator/machine/translator/.
// Prints the game's `ok`, `FAIL` and `done` lines and whatever else went wrong.
import fs from 'node:fs';
import { loadCore, Machine } from '../../web/src/emulator/machine/machine.ts';
import { must } from '../../tools/lib/args.ts';
const [wasm, jar, jad, jit] = process.argv.slice(2);
await loadCore(fs.readFileSync(must(wasm, 'the emulator')));
Machine.translation = jit === 'all' ? jit : false;
const epoch = 1.7e12;
const m = new Machine({
  jar: new Uint8Array(fs.readFileSync(must(jar, 'CHECKS.jar'))).buffer,
  width: 64,
  height: 64,
  now: epoch,
  attrs: fs.readFileSync(must(jad, 'ATTRS.jad'), 'utf8'),
});
for (let now = 0; now < 6000 && !m.hasEnded && !m.fault; now += 5) {
  if (now === 1500) m.isAside = true;
  if (now === 2500) m.isAside = false;
  for (let i = 0; i < 12; i++) if (m.advance(epoch + now, 20000) > 0) break;
}
console.log(m.log);
if (m.fault) console.log('fault: ' + m.fault);
if (jit) {
  const { translated, refused } = must(m.translator, 'the translator');
  console.log(
    translated > 100 && !refused ? 'ok jit.used' : `FAIL jit.used ${translated} translated, ${refused} refused`,
  );
}
