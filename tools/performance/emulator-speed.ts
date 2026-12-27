// Plays games headless in WebAssembly on a virtual clock and times it.
// usage: node tools/performance/emulator-speed.ts CORE.wasm MS 'KEYS' GAME.jar... [--runs N] [--json]
//
// Times are processor time of this process, not wall time, so that other work on the machine
// disturbs them less. Per game: `play` is the whole run, `worst` the longest single 5 ms step
// (a long step is a dropped frame), `open` the time to load the JAR and start the game, and
// `first` the time from opening until the game has drawn its first picture with something on it.
// With --runs N each game is played N times and the fastest run is kept.
import fs from 'node:fs';
import { load, Machine } from '../../web/src/emulator/machine/machine.ts';
import { Args, must } from '../lib/args.ts';
/** One run of a game, or the best of several. Times are in milliseconds. */
interface Row {
  name: string;
  play: number;
  worst: number;
  open: number;
  first: number;
  frames: number;
  heap: number;
  fault: string;
}
const args = new Args();
const runs = args.number('--runs', 1);
const json = args.has('--json');
const [core, ms, keys, ...jars] = args.rest;
const cpu = () => {
  const u = process.cpuUsage();
  return (u.user + u.system) / 1000;
};
const t00 = cpu();
await load(fs.readFileSync(must(core, 'CORE.wasm')));
const compile = cpu() - t00;
const until = +must(ms, 'MS');
const script = must(keys, 'KEYS')
  .split(' ')
  .filter(Boolean)
  .flatMap((w): [at: number, code: number, down: number][] => {
    const [at, code] = w.split(':');
    const t = Number(at);
    const c = Number(must(code, `the key of ${w}`));
    return [
      [t, c, 1],
      [t + 90, c, 0],
    ];
  })
  .sort((a, b) => a[0] - b[0]);

function play(jar: string): Row {
  const epoch = 1.7e12;
  const data = new Uint8Array(fs.readFileSync(jar)).buffer;
  const t0 = cpu();
  const m = new Machine({ jar: data, width: 240, height: 320, now: epoch });
  const open = cpu() - t0;
  let k = 0;
  let worst = 0;
  let first = 0;
  let seen = 0;
  const px = new Uint8Array(m.size);
  for (let now = 0; now < until && !m.ended && !m.fault; now += 5) {
    for (let p; (p = script[k]) && p[0] <= now; k++) m.key(p[1], p[2]);
    const s = cpu();
    for (let i = 0; i < 12; i++) if (m.advance(epoch + now, 100000) > 0) break;
    worst = Math.max(worst, cpu() - s);
    if (!first && m.frame !== seen) {
      seen = m.frame;
      m.pixels(px);
      const a = new Uint32Array(px.buffer);
      const hues = new Set<number | undefined>();
      for (let i = 0; i < a.length && hues.size < 6; i += 7) hues.add(a[i]);
      if (hues.size > 5) first = cpu() - t0;
    }
  }
  const r = {
    name: jar.split('/').pop() ?? jar,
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

const rows: Row[] = [];
for (const jar of jars) {
  let found: Row | undefined;
  for (let i = 0; i < runs; i++) {
    const r = play(jar);
    if (!found || r.play < found.play)
      found = {
        ...r,
        worst: Math.min(r.worst, found?.worst ?? 1e9),
        open: Math.min(r.open, found?.open ?? 1e9),
        first: Math.min(r.first, found?.first ?? 1e9),
      };
    else {
      found.worst = Math.min(found.worst, r.worst);
      found.open = Math.min(found.open, r.open);
      found.first = Math.min(found.first, r.first);
    }
  }
  const best = must(found, 'a run of the game');
  rows.push(best);
  if (!json)
    console.log(
      `${best.name.slice(0, 28).padEnd(28)} play ${best.play.toFixed(0).padStart(6)} ms  worst ${best.worst.toFixed(1).padStart(6)} ms  open ${best.open.toFixed(1).padStart(6)} ms  first picture ${best.first.toFixed(0).padStart(5)} ms  ${best.frames} frames  heap ${best.heap} KB ${best.fault}`,
    );
}
const sum = (f: (r: Row) => number) => rows.reduce((a, r) => a + f(r), 0);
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
