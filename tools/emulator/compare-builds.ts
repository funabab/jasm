import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  MAX_TURNS_PER_STEP,
  MIN_STEP_MS,
  OPENING_START_TIME,
  parseKeys,
  WORK_PER_TURN,
} from '../../web/src/emulator/discovery/game-opening.ts';
import type * as MachineModule from '../../web/src/emulator/machine/machine.ts';
import { isNumber, isRecord, isString, isStringList, recordOf } from '../../web/src/shared/guards.ts';
import { Args } from '../lib/args.ts';
import { inRoot } from '../lib/paths.ts';

interface Playthrough {
  shots: string[];
  sound: string;
  frames: number;
  fault: string;
}

const USAGE = `usage: node tools/emulator/compare-builds.ts OLD.wasm NEW.wasm GAME.jar... [--ms 20000]
Plays each game in two builds by the keys of tools/emulator/keys.txt, and compares pictures and sound.
  FILE.wasm:plain   plays it without translating the game's code
  FILE.wasm:all     translates everything, not only what runs often
  OLD as a folder   compares with the results kept there, or keeps those of NEW when there are none`;
const PICTURE_EVERY_MS = 250;

const args = new Args(USAGE);
const until = args.number('--ms', 20000);
const [oldBuild = '', newBuild = '', ...jars] = args.expectRest(3, Infinity);
const keyEvents = parseKeys(fs.readFileSync(inRoot('tools/emulator/keys.txt'), 'utf8').trim());

const isPlaythrough = recordOf<Playthrough>(
  { shots: isStringList, sound: isString, frames: isNumber, fault: isString },
  {},
);
const isMachineModule = (value: unknown): value is typeof MachineModule =>
  isRecord(value) && typeof value.loadCore === 'function' && typeof value.Machine === 'function';

async function importOwnCopyFor(build: string): Promise<typeof MachineModule> {
  const copy: unknown = await import(`../../web/src/emulator/machine/machine.ts?${encodeURIComponent(build)}`);
  if (!isMachineModule(copy)) throw new Error('web/src/emulator/machine/machine.ts has no emulator');
  return copy;
}

async function play(build: string, jarFile: string): Promise<{ playthrough: Playthrough; translation: string }> {
  const { loadCore, Machine } = await importOwnCopyFor(build);
  Machine.translation = build.endsWith(':all') ? 'all' : !build.endsWith(':plain');
  await loadCore(fs.readFileSync(build.replace(/:(plain|all)$/, '')));
  const jar = new Uint8Array(fs.readFileSync(jarFile)).buffer;
  const machine = new Machine({ jar, width: 240, height: 320, now: OPENING_START_TIME });
  const pixels = new Uint8Array(machine.pictureBytes);
  const shots: string[] = [];
  const sound = crypto.createHash('md5');
  let nextEvent = 0;
  for (let now = 0; now < until && !machine.hasEnded && !machine.fault; now += MIN_STEP_MS) {
    for (let event; (event = keyEvents[nextEvent]) && event[0] <= now; nextEvent++) machine.key(event[1], event[2]);
    let idleMs = 0;
    for (let turn = 0; turn < MAX_TURNS_PER_STEP && idleMs <= 0; turn++)
      idleMs = machine.advance(OPENING_START_TIME + now, WORK_PER_TURN);
    const samples = machine.audio();
    if (samples) sound.update(new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength));
    if (now % PICTURE_EVERY_MS === 0) shots.push(crypto.createHash('md5').update(machine.pixels(pixels)).digest('hex'));
  }
  const playthrough = { shots, sound: sound.digest('hex'), frames: machine.frame, fault: machine.fault };
  const { translator } = machine;
  const translation = translator
    ? `; ${translator.translated} translated, ${translator.moduleBytes >> 10} KB in ${translator.milliseconds.toFixed()} ms`
    : '';
  machine.close();
  return { playthrough, translation };
}

const isFolder = (file: string): boolean => fs.statSync(file, { throwIfNoEntry: false })?.isDirectory() ?? false;
const keptFileOf = (jarFile: string): string => path.join(oldBuild, `${path.basename(jarFile)}.${until}.json`);

function readKept(jarFile: string): Playthrough | undefined {
  const file = keptFileOf(jarFile);
  if (!fs.existsSync(file)) return undefined;
  const kept: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!isPlaythrough(kept)) throw new Error(`${file} is not what this script keeps there`);
  return kept;
}

function findDifference(before: Playthrough, after: Playthrough): string | null {
  const first = before.shots.findIndex((shot, i) => shot !== after.shots[i]);
  if (first >= 0) return `pictures, first at ${first * PICTURE_EVERY_MS} ms`;
  if (before.shots.length !== after.shots.length) return 'number of pictures';
  if (before.sound !== after.sound) return 'sound';
  return before.frames !== after.frames || before.fault !== after.fault ? 'frame count or fault' : null;
}

let same = 0;
let different = 0;
for (const jarFile of jars) {
  const { playthrough: after, translation } = await play(newBuild, jarFile);
  const before = isFolder(oldBuild) ? readKept(jarFile) : (await play(oldBuild, jarFile)).playthrough;
  let outcome = 'kept';
  if (before) {
    const difference = findDifference(before, after);
    if (difference) different++;
    else same++;
    outcome = difference ? `DIFF ${difference}` : `same ${after.shots.length} pictures and sound`;
  } else fs.writeFileSync(keptFileOf(jarFile), JSON.stringify(after));
  const frames = `${before?.frames ?? after.frames} / ${after.frames} frames`;
  console.log(`${path.basename(jarFile).slice(0, 40).padEnd(40)} ${outcome} (${frames}${translation})`);
}
const kept = jars.length - same - different;
console.log(`${same} same, ${different} differ${kept ? `, ${kept} only kept, compared with nothing` : ''}`);
process.exit(different ? 1 : 0);
