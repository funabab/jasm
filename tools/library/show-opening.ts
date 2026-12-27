import fs from 'node:fs';
import path from 'node:path';
import { OPENING_START_TIME, playScript } from '../../web/src/emulator/discovery/game-opening.ts';
import { loadCore, Machine, probeJar } from '../../web/src/emulator/machine/machine.ts';
import type { Bytes } from '../../web/src/shared/bytes.ts';
import { Args, must } from '../lib/args.ts';
import { drawContactSheet } from '../lib/contact-sheet.ts';
import { inRoot } from '../lib/paths.ts';

const USAGE = `usage: node tools/library/show-opening.ts GAME.jar OUT.png [WIDTHxHEIGHT]
Plays a game by a list of keys and lays its pictures out, to find the keys that lead into play.
  --keys "3000:-5 5000:d-4 5500:u-4"   milliseconds and key: pressed and released, or down and up
  --ms 30000        how long it is played
  --from 0          the time of the first picture
  --every 1000      the time between two pictures
  --maker 0|1|2     whose key codes the phone has
  --attrs TEXT      lines of a descriptor, instead of the one that says English`;
const COLUMNS = 10;
const LARGE_SCREEN_WIDTH = 200;

const args = new Args(USAGE);
const keys = args.value('--keys') ?? '';
const until = args.number('--ms', 30000);
const from = args.number('--from', 0);
const every = args.number('--every', 1000);
const maker = args.number('--maker', 0);
const attributes = args.value('--attrs') ?? '@microedition.locale: en-US\n';
const [jarFile = '', sheetFile = '', size] = args.expectRest(2, 3);

await loadCore(fs.readFileSync(inRoot('web/bin/jasm.wasm')));
const jar = new Uint8Array(fs.readFileSync(jarFile)).buffer;
const [columns, rows] = (size ?? (probeJar(jar).screen || '240x320')).split('x').map(Number);
const width = must(columns, 'the width of the screen');
const height = must(rows, 'the height of the screen');
const machine = new Machine({ jar, width, height, now: OPENING_START_TIME, attrs: attributes });
if (maker) machine.keyMaker = maker;

const pictures: Bytes[] = [];
const began = performance.now();
let next = from;
let stoppedAt = 0;
function takePicturesUntil(now: number): void {
  for (; next <= now; next += every) pictures.push(machine.pixels());
}
for (const now of playScript(machine, { keys, until }, { yieldEveryGameMs: 50 })) {
  stoppedAt = now;
  takePicturesUntil(now);
}
takePicturesUntil(until);

const step = width >= LARGE_SCREEN_WIDTH ? 2 : 1;
fs.writeFileSync(sheetFile, drawContactSheet(pictures, [width, height], { columns: COLUMNS, step }));
const spent = (performance.now() - began).toFixed();
const fault = machine.fault ? `, stopped: ${machine.fault}` : '';
const ending = machine.hasEnded ? `, ended at ${stoppedAt}` : '';
console.log(
  `${path.basename(jarFile)} ${width}x${height}: ${pictures.length} pictures, ${spent} ms for ${until} ms${fault}${ending}`,
);
