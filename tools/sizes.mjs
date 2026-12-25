// Asks every game of a list which screen it was made for (web/js/size.js).
// usage: node tools/sizes.mjs GAMES.json OUT.jsonl [--part I/N]     GAMES: [{ file, local, attrs? }]
// Results are added to OUT as they come, and games it already holds are left out.
import fs from 'node:fs';
import path from 'node:path';
import { load } from '../web/js/core.js';
import { sizeOf } from '../web/js/size.js';
const args = process.argv.slice(2), p = args.indexOf('--part'), [i, n] = p < 0 ? [0, 1] : args.splice(p, 2)[1].split('/').map(Number);
const [list, out] = args, had = new Set(fs.existsSync(out) ? fs.readFileSync(out, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).file) : []);
await load(fs.readFileSync(path.join(import.meta.dirname, '../web/bin/jasm.wasm')));
for (const g of JSON.parse(fs.readFileSync(list)).filter((g, k) => k % n === i && !had.has(g.file))) {
  const attrs = Object.entries(g.attrs ?? {}).map(([k, v]) => `${k}: ${v}\n`).join(''), t = performance.now();
  let r;
  try { r = sizeOf({ jar: fs.readFileSync(g.local), attrs }); } catch (e) { r = { how: 'failed', sizes: [], why: String(e.message) }; }
  fs.appendFileSync(out, JSON.stringify({ file: g.file, ...r, ms: Math.round(performance.now() - t) }) + '\n');
}
