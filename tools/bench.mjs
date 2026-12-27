// Plays games headless in WebAssembly on a virtual clock and times it.
// usage: node tools/bench.mjs CORE.wasm MS 'KEYS' GAME.jar... [--runs N] [--json]
//
// Times are processor time of this process, not wall time, so that other work on the machine
// disturbs them less. Per game: `play` is the whole run, `worst` the longest single 5 ms step
// (a long step is a dropped frame), `open` the time to load the JAR and start the game, and
// `first` the time from opening until the game has drawn its first picture with something on it.
// With --runs N each game is played N times and the fastest run is kept.
import fs from 'node:fs';
import { load, Machine } from '../web/js/core.js';
const args = process.argv.slice(2);
const flag = (name, d) => {
  const i = args.indexOf(name);
  if (i < 0) return d;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};
const runs = +flag('--runs', 1);
const json = args.includes('--json');
if (json) args.splice(args.indexOf('--json'), 1);
const [core, ms, keys, ...jars] = args;
const cpu = () => {
  const u = process.cpuUsage();
  return (u.user + u.system) / 1000;
};
const t00 = cpu();
await load(fs.readFileSync(core));
const compile = cpu() - t00;
const script = keys
  .split(' ')
  .filter(Boolean)
  .flatMap((w) => {
    const [t, c] = w.split(':').map(Number);
    return [
      [t, c, 1],
      [t + 90, c, 0],
    ];
  })
  .sort((a, b) => a[0] - b[0]);

function play(jar) {
  const epoch = 1.7e12;
  const data = fs.readFileSync(jar);
  const t0 = cpu();
  const m = new Machine({ jar: data, width: 240, height: 320, now: epoch });
  const open = cpu() - t0;
  let k = 0;
  let worst = 0;
  let first = 0;
  let seen = 0;
  const px = new Uint8Array(m.size);
  for (let now = 0; now < +ms && !m.ended && !m.fault; now += 5) {
    while (k < script.length && script[k][0] <= now) {
      m.key(script[k][1], script[k][2]);
      k++;
    }
    const s = cpu();
    for (let i = 0; i < 12; i++) if (m.advance(epoch + now, 100000) > 0) break;
    worst = Math.max(worst, cpu() - s);
    if (!first && m.frame !== seen) {
      seen = m.frame;
      m.pixels(px);
      const a = new Uint32Array(px.buffer);
      const hues = new Set();
      for (let i = 0; i < a.length && hues.size < 6; i += 7) hues.add(a[i]);
      if (hues.size > 5) first = cpu() - t0;
    }
  }
  const r = {
    name: jar.split('/').pop(),
    play: cpu() - t0,
    worst,
    open,
    first,
    frames: m.frame,
    heap: m.heapKB,
    fault: m.fault,
  };
  m.close();
  return r;
}

const rows = [];
for (const jar of jars) {
  let best;
  for (let i = 0; i < runs; i++) {
    const r = play(jar);
    if (!best || r.play < best.play)
      best = {
        ...r,
        worst: Math.min(r.worst, best?.worst ?? 1e9),
        open: Math.min(r.open, best?.open ?? 1e9),
        first: Math.min(r.first, best?.first ?? 1e9),
      };
    else {
      best.worst = Math.min(best.worst, r.worst);
      best.open = Math.min(best.open, r.open);
      best.first = Math.min(best.first, r.first);
    }
  }
  rows.push(best);
  if (!json)
    console.log(
      `${best.name.slice(0, 28).padEnd(28)} play ${best.play.toFixed(0).padStart(6)} ms  worst ${best.worst.toFixed(1).padStart(6)} ms  open ${best.open.toFixed(1).padStart(6)} ms  first picture ${best.first.toFixed(0).padStart(5)} ms  ${best.frames} frames  heap ${best.heap} KB ${best.fault}`,
    );
}
const sum = (f) => rows.reduce((a, r) => a + f(r), 0);
const total = {
  compile,
  play: sum((r) => r.play),
  worst: Math.max(...rows.map((r) => r.worst)),
  worstMean: sum((r) => r.worst) / rows.length,
  open: sum((r) => r.open),
  first: sum((r) => r.first),
};
if (json) console.log(JSON.stringify({ total, rows }));
else
  console.log(
    `total play ${total.play.toFixed(0)} ms, worst step ${total.worst.toFixed(1)} ms (mean of games ${total.worstMean.toFixed(1)}), open ${total.open.toFixed(0)} ms, first picture ${total.first.toFixed(0)} ms, compile ${compile.toFixed(0)} ms`,
  );
