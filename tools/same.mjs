// Checks that two builds of the WebAssembly core draw the same pictures and make the same sound.
// usage: node tools/same.mjs A.wasm B.wasm GAME.jar... [--ms 20000]
// Each game is played by both on a virtual clock with the keys in tools/keys.txt; the picture is
// hashed every 250 ms, the sound all the way through. Exit status 1 when something differs.
// A module followed by `:plain` is played without the translator of web/js/jit.js, one followed
// by `:all` with everything going through it, so that
// `web/bin/jasm.wasm:plain web/bin/jasm.wasm` checks that translated code does what it should.
// A may also be a directory: B's results are then compared with the ones kept there, or kept there
// when there are none yet. That spares playing the older build again each time.
// (tools/same.py does the same for two builds of the headless player.)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const args = process.argv.slice(2);
const at = args.indexOf('--ms');
const ms = at < 0 ? 20000 : +args.splice(at, 2)[1];
const [a, b, ...jars] = args;
const keys = fs
  .readFileSync(path.join(import.meta.dirname, 'keys.txt'), 'utf8')
  .trim()
  .split(' ')
  .filter(Boolean)
  .flatMap((w) => {
    const [t, c] = w.split(':').map(Number);
    return [
      [t, c, 1],
      [t + 90, c, 0],
    ];
  })
  .sort((x, y) => x[0] - y[0]);

async function play(wasm, jar) {
  // A fresh copy of the wrapper for each build: it compiles one module and keeps it.
  const { load, Machine } = await import(`../web/js/core.js?${encodeURIComponent(wasm)}`);
  Machine.jit = wasm.endsWith(':all') ? 'all' : !wasm.endsWith(':plain');
  await load(fs.readFileSync(wasm.replace(/:(plain|all)$/, '')));
  const epoch = 1.7e12;
  const m = new Machine({ jar: fs.readFileSync(jar), width: 240, height: 320, now: epoch });
  const shots = [];
  const sound = crypto.createHash('md5');
  const px = new Uint8Array(m.size);
  let k = 0;
  for (let now = 0; now < ms && !m.ended && !m.fault; now += 5) {
    while (k < keys.length && keys[k][0] <= now) {
      m.key(keys[k][1], keys[k][2]);
      k++;
    }
    for (let i = 0; i < 12; i++) if (m.advance(epoch + now, 100000) > 0) break;
    const s = m.audio();
    if (s) sound.update(new Uint8Array(s.buffer, s.byteOffset, s.byteLength));
    if (now % 250 === 0) shots.push(crypto.createHash('md5').update(m.pixels(px)).digest('hex'));
  }
  const r = { shots, sound: sound.digest('hex'), frames: m.frame, fault: m.fault, jit: m.jit };
  m.close();
  return r;
}

/** The results of `a`: played now, or read from the directory it is. Undefined when they are not there yet. */
async function first(jar) {
  if (!fs.existsSync(a) || !fs.statSync(a).isDirectory()) return play(a, jar);
  const f = path.join(a, `${path.basename(jar)}.${ms}.json`);
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f)) : undefined;
}

let bad = 0;
for (const jar of jars) {
  const y = await play(b, jar);
  const was = await first(jar);
  const x = was ?? y;
  const name = path.basename(jar).slice(0, 40).padEnd(40);
  const off = x.shots.findIndex((h, i) => h !== y.shots[i]);
  const what =
    off >= 0 || x.shots.length !== y.shots.length
      ? `DIFF pictures, first at ${off * 250} ms`
      : x.sound !== y.sound
        ? 'DIFF sound'
        : x.frames !== y.frames || x.fault !== y.fault
          ? 'DIFF frame count or fault'
          : `same ${x.shots.length} pictures and sound`;
  if (!was)
    fs.writeFileSync(
      path.join(a, `${path.basename(jar)}.${ms}.json`),
      JSON.stringify({ shots: y.shots, sound: y.sound, frames: y.frames, fault: y.fault }),
    );
  if (what.startsWith('DIFF')) bad++;
  console.log(
    `${name} ${was ? what : 'kept'} (${x.frames} / ${y.frames} frames${y.jit ? `; ${y.jit.count} translated, ${y.jit.bytes >> 10} KB in ${y.jit.spent.toFixed()} ms` : ''})`,
  );
}
console.log(`${jars.length - bad} same, ${bad} differ`);
process.exit(bad ? 1 : 0);
