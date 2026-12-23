// Plays games headless in WebAssembly on a virtual clock and times it.
// usage: node tools/bench.mjs CORE.wasm MS 'KEYS' GAME.jar...
import fs from 'node:fs';
import { load, Machine } from '../web/js/core.js';
const [core, ms, keys, ...jars] = process.argv.slice(2);
await load(fs.readFileSync(core));
let total = 0;
for (const jar of jars) {
  const epoch = 1.7e12;
  const m = new Machine({ jar: fs.readFileSync(jar), width: 240, height: 320, now: epoch });
  const script = keys.split(' ').filter(Boolean).flatMap((w) => { const [t, c] = w.split(':').map(Number); return [[t, c, 1], [t + 90, c, 0]]; }).sort((a, b) => a[0] - b[0]);
  const t0 = performance.now();
  let k = 0, worst = 0;
  for (let now = 0; now < +ms && !m.ended && !m.fault; now += 5) {
    while (k < script.length && script[k][0] <= now) { m.key(script[k][1], script[k][2]); k++; }
    const s = performance.now();
    for (let i = 0; i < 12; i++) if (m.advance(epoch + now, 100000) > 0) break;
    worst = Math.max(worst, performance.now() - s);
  }
  const t = performance.now() - t0;
  total += t;
  console.log(`${jar.split('/').pop().slice(0, 28).padEnd(28)} ${t.toFixed(0).padStart(6)} ms  worst step ${worst.toFixed(1).padStart(5)} ms  ${m.frame} frames  heap ${m.heapKB} KB ${m.fault}`);
  m.close();
}
console.log(`total ${total.toFixed(0)} ms`);
