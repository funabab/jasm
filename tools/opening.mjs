// Plays a game with a list of keys and lays its pictures out, to find the keys that lead into play.
// usage: node tools/opening.mjs GAME.jar OUT.png [WxH] [--keys "3000:-5 ..."] [--every 1000] [--ms 30000] [--from MS] [--maker 0|1|2] [--attrs TEXT]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { load, Machine, probe } from '../web/js/core.js';
import { play, DAWN } from '../web/js/opening.js';
const args = process.argv.slice(2);
const opt = (n, d) => {
  const i = args.indexOf('--' + n);
  return i < 0 ? d : args.splice(i, 2)[1];
};
const keys = opt('keys', '');
const every = +opt('every', 1000);
const ms = +opt('ms', 30000);
const attrs = opt('attrs', '@microedition.locale: en-US\n');
const from = +opt('from', 0);
const maker = +opt('maker', 0);
const [jar, out, size] = args;
const here = import.meta.dirname;
await load(fs.readFileSync(path.join(here, '../web/bin/jasm.wasm')));
const bytes = fs.readFileSync(jar);
const [width, height] = (size || probe(bytes).screen || '240x320').split('x').map(Number);
const m = new Machine({ jar: bytes, width, height, now: DAWN, attrs });
const shots = [];
if (maker) m.maker = maker;
const t = performance.now();
let next = from;
let at = 0;
for (const now of play(m, { keys, until: ms }, { every: 50 })) {
  at = now;
  while (now >= next) {
    shots.push(m.pixels());
    next += every;
  }
}
while (next <= ms) {
  shots.push(m.pixels());
  next += every;
}
const raw = out + '.raw';
fs.writeFileSync(raw, Buffer.concat(shots));
execFileSync('python3', [path.join(here, 'sheet.py'), raw, out, `${width}x${height}`, '10', width >= 200 ? '2' : '1']);
fs.rmSync(raw);
console.log(
  `${path.basename(jar)} ${width}x${height}: ${shots.length} pictures, ${(performance.now() - t).toFixed()} ms for ${ms} ms${m.fault ? ', stopped: ' + m.fault : ''}${m.ended ? ', ended at ' + at : ''}`,
);
