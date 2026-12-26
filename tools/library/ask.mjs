// Answers questions about JARs, one JSON line each: {size: path, attrs} -> sizeOf; {still: path, screen, attrs} -> the moment worth a picture, the earliest that is nearly as good as the best.
import fs from 'node:fs'; // Limits count the time this process worked, so a busy computer changes no answer.
performance.now = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1000; };
import os from 'node:os'; import readline from 'node:readline';
const R=new URL('../../web/',import.meta.url).pathname;
const { load, Machine } = await import(R+'js/core.js'), { sizeOf } = await import(R+'js/size.js'), { play, rate, WAYS, WORTH, DAWN } = await import(R+'js/opening.js');
await load(fs.readFileSync(R+'bin/jasm.wasm'));
const LOCALE='@microedition.locale: en-US\n';
function still(jar, width, height, attrs) {
  const seen = [];
  for (const w of 'abc') {
    let m;
    try {
      const own = new Set(), t1 = performance.now();
      m = new Machine({ jar, width, height, now: DAWN, attrs: attrs + LOCALE }); m.can = 32;
      for (const at of play(m, { keys: WAYS[w], until: 30000 }, { every: 500 })) { if (m.faced) own.add(at); if (performance.now() - t1 > 3000) break; }
      m.close(); m = new Machine({ jar, width, height, now: DAWN, attrs: attrs + LOCALE });
      const px = new Uint8Array(m.size), t = performance.now(); let was = -1;
      for (const at of play(m, { keys: WAYS[w], until: 30000 }, { every: 500 })) { if (m.frame !== was && !own.has(at)) { was = m.frame; seen.push([rate(m.pixels(px), width), w, at]); } if (performance.now() - t > 3000) break; }
    } catch (e) { seen.push([0, 'a', 0]); }
    try { m?.close(); } catch {}
    if (seen.some((x) => x[0] >= .88)) break; // no other way would be taken over this one
  }
  const top = Math.max(0, ...seen.map((s) => s[0])), good = seen.filter((s) => s[0] >= top * 0.88).sort((x, y) => x[2] - y[2])[0] ?? [0, 'a', 0];
  return { still: good[0] < WORTH ? '' : good[1] + good[2], rate: +good[0].toFixed(3) };
}
for await (const l of readline.createInterface({ input: process.stdin })) {
  const q = JSON.parse(l); let r;
  try { const jar = fs.readFileSync(q.size ?? q.still); r = q.size ? sizeOf({ jar, attrs: q.attrs ?? '' }) : still(jar, ...q.screen, q.attrs ?? ''); } catch (e) { r = { bad: String(e.message).slice(0, 200) }; }
  process.stdout.write(JSON.stringify(r) + '\n');
}
