// The self-test MIDlet in the browser build, with a host that offers nothing: what that build
// leaves out has to fail for a game the way it fails in a build that has it and no host to help.
// usage: node tools/selftest.mjs web/bin/jasm.wasm CHECKS.jar ATTRS.jad [all]     (tools/selftest.py runs it)
// With `all` everything goes through the translator of web/js/jit.js.
// Prints the game's `ok`, `FAIL` and `done` lines and whatever else went wrong.
import fs from 'node:fs';
import path from 'node:path';
const [wasm, jar, jad, jit] = process.argv.slice(2);
const { load, Machine } = await import(path.join(import.meta.dirname, '../web/js/core.js'));
await load(fs.readFileSync(wasm));
Machine.jit = jit === 'all' ? jit : false;
const epoch = 1.7e12;
const m = new Machine({
  jar: fs.readFileSync(jar),
  width: 64,
  height: 64,
  now: epoch,
  attrs: fs.readFileSync(jad, 'utf8'),
});
for (let now = 0; now < 6000 && !m.ended && !m.fault; now += 5) {
  if (now === 1500) m.aside = true;
  if (now === 2500) m.aside = false;
  for (let i = 0; i < 12; i++) if (m.advance(epoch + now, 20000) > 0) break;
}
console.log(m.log);
if (m.fault) console.log('fault: ' + m.fault);
if (jit)
  console.log(
    m.jit.count > 100 && !m.jit.failed
      ? 'ok jit.used'
      : `FAIL jit.used ${m.jit.count} translated, ${m.jit.failed} refused`,
  );
