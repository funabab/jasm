// Plays a game with a list of keys and lays its pictures out, to find the keys that lead into play.
// usage: node tools/library/show-opening.ts GAME.jar OUT.png [WxH] [--keys "3000:-5 ..."] [--every 1000] [--ms 30000] [--from MS] [--maker 0|1|2] [--attrs TEXT]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { load, Machine, probe } from '../../web/src/emulator/machine/machine.ts';
import type { Bytes } from '../../web/src/emulator/machine/machine.ts';
import { play, DAWN } from '../../web/src/emulator/discovery/game-opening.ts';
import { Args, must } from '../lib/args.ts';
const args = new Args();
const keys = args.value('--keys') ?? '';
const every = args.number('--every', 1000);
const ms = args.number('--ms', 30000);
const attrs = args.value('--attrs') ?? '@microedition.locale: en-US\n';
const from = args.number('--from', 0);
const maker = args.number('--maker', 0);
const jar = must(args.rest[0], 'GAME.jar');
const out = must(args.rest[1], 'OUT.png');
const size = args.rest[2];
const here = import.meta.dirname;
await load(fs.readFileSync(path.join(here, '../../web/bin/jasm.wasm')));
const bytes = new Uint8Array(fs.readFileSync(jar)).buffer;
const [w, h] = (size || probe(bytes).screen || '240x320').split('x').map(Number);
const width = must(w, 'the width of the screen');
const height = must(h, 'the height of the screen');
const m = new Machine({ jar: bytes, width, height, now: DAWN, attrs });
const shots: Bytes[] = [];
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
execFileSync('python3', [
  path.join(here, '../lib/contact_sheet.py'),
  raw,
  out,
  `${width}x${height}`,
  '10',
  width >= 200 ? '2' : '1',
]);
fs.rmSync(raw);
console.log(
  `${path.basename(jar)} ${width}x${height}: ${shots.length} pictures, ${(performance.now() - t).toFixed()} ms for ${ms} ms${m.fault ? ', stopped: ' + m.fault : ''}${m.ended ? ', ended at ' + at : ''}`,
);
