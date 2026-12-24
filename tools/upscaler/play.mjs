// play.mjs CORE.wasm GAME.jar OUT.raw 'KEYS' MS EVERY : plays one game without a screen and writes a
// picture (BGRA) every EVERY ms. For frames.py on machines that have Node and not Blood.
import fs from 'node:fs';
const at = fs.existsSync(new URL('./core.mjs', import.meta.url)) ? './core.mjs' : '../../web/js/core.js';
const { load, probe, Machine } = await import(at);
const [core, jar, out, keys, ms, every] = process.argv.slice(2);
await load(fs.readFileSync(core));
const data = fs.readFileSync(jar), epoch = 1.7e12, size = /(?<!\d)(\d{3})[xX_](\d{3})(?!\d)/.exec(jar.split('/').pop())?.slice(1) ?? probe(data).screen.split('x');
const [width, height] = size.length === 2 ? size.map(Number) : [240, 320];
const m = new Machine({ jar: data, width, height, now: epoch }), fd = fs.openSync(out, 'w'), t0 = Date.now(); let k = 0, next = +every, now = 0;
const script = keys.split(' ').filter(Boolean).flatMap((w) => { const [t, c] = w.split(':').map(Number); return [[t, c, 1], [t + 90, c, 0]]; }).sort((a, b) => a[0] - b[0]);
for (; now < +ms && !m.ended && !m.fault && Date.now() - t0 < 25000; now += 5) {
  while (k < script.length && script[k][0] <= now) { m.key(script[k][1], script[k][2]); k++; }
  for (let i = 0; i < 12; i++) if (m.advance(epoch + now, 100000) > 0) break;
  if (now >= next) { fs.writeSync(fd, m.pixels()); next += +every; }
}
fs.closeSync(fd); console.error(`${width}x${height} ${now} ms played ${m.fault}`);
