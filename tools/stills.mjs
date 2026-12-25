// Finds the moment worth a picture for each game of a list, for `still` in the site's game list.
// usage: node tools/stills.mjs GAMES.json OUT.jsonl [--part I/N]     GAMES: [{file, local, screen, attrs}]
// Every way into a game (opening.js) is played for a while and its pictures are rated; the
// earliest one that is nearly as good as the best wins. Moments with one of the phone's own screens
// up (a list, a form, a menu over the game) do not count: they tell nothing about the game.
// Results are added to OUT as they come, and games it already holds are left out.
import fs from 'node:fs';
import path from 'node:path';
import { load, Machine } from '../web/js/core.js';
import { play, rate, WAYS, WORTH, DAWN } from '../web/js/opening.js';
const args = process.argv.slice(2), p = args.indexOf('--part'), [i, n] = p < 0 ? [0, 1] : args.splice(p, 2)[1].split('/').map(Number);
const [list, out] = args, had = new Set(fs.existsSync(out) ? fs.readFileSync(out, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).file) : []);
await load(fs.readFileSync(path.join(import.meta.dirname, '../web/bin/jasm.wasm')));
const games = JSON.parse(fs.readFileSync(list)).filter((g, k) => k % n === i && !had.has(g.file));
for (const g of games) {
  const [width, height] = g.screen.split('x').map(Number), seen = [];
  const attrs = Object.entries(g.attrs ?? {}).map(([k, v]) => `${k}: ${v}\n`).join('') + '@microedition.locale: en-US\n';
  const t0 = performance.now();
  for (const w of 'abc') {
    let m;
    try {
      // The core only says so to a host that shows them, and then draws less, so that is a run of its own.
      const own = new Set(), t1 = performance.now();
      m = new Machine({ jar: fs.readFileSync(g.local), width, height, now: DAWN, attrs });
      m.can = 32;
      for (const at of play(m, { keys: WAYS[w], until: 30000 }, { every: 500 })) { if (m.faced) own.add(at); if (performance.now() - t1 > 6000) break; }
      m.close();
      m = new Machine({ jar: fs.readFileSync(g.local), width, height, now: DAWN, attrs });
      const px = new Uint8Array(m.size), t = performance.now();
      let was = -1;
      for (const at of play(m, { keys: WAYS[w], until: 30000 }, { every: 500 })) {
        if (m.frame !== was && !own.has(at)) { was = m.frame; seen.push([rate(m.pixels(px), width), w, at]); }
        if (performance.now() - t > 6000) break;
      }
    } catch (e) { seen.push([0, 'a', 0, String(e.message)]); }
    m?.close();
  }
  const top = Math.max(0, ...seen.map((s) => s[0])), good = seen.filter((s) => s[0] >= top * 0.88).sort((x, y) => x[2] - y[2])[0] ?? [0, 'a', 0];
  fs.appendFileSync(out, JSON.stringify({ file: g.file, still: good[0] < WORTH ? '' : good[1] + good[2], score: +good[0].toFixed(3), ms: Math.round(performance.now() - t0) }) + '\n');
}
