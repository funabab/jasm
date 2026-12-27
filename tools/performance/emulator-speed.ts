import fs from 'node:fs';
import path from 'node:path';
import {
  MAX_TURNS_PER_STEP,
  MIN_STEP_MS,
  OPENING_START_TIME,
  parseKeys,
  WORK_PER_TURN,
} from '../../web/src/emulator/discovery/game-opening.ts';
import { loadCore, Machine } from '../../web/src/emulator/machine/machine.ts';
import { Args, must } from '../lib/args.ts';

interface Timing {
  name: string;
  play: number;
  worst: number;
  open: number;
  first: number;
  frames: number;
  heap: number;
  fault: string;
}

const USAGE = `usage: node tools/performance/emulator-speed.ts CORE.wasm MS 'KEYS' GAME.jar... [--runs N] [--json]
Plays games for MS milliseconds of the phone's clock and tells the processor time it takes:
  play    the whole run
  worst   the longest step of 5 ms; a long one is a dropped frame
  open    loading the JAR and starting the game
  first   from opening until the first picture with something on it
With --runs N each game is played N times and the fastest run counts.`;
const COLOURS_OF_A_PICTURE = 6;
const EVERY_NTH_PIXEL = 7;

const args = new Args(USAGE);
const runs = args.number('--runs', 1);
const printsJson = args.has('--json');
const [coreFile = '', milliseconds, keys, ...jars] = args.expectRest(4, Infinity);
const until = Number(milliseconds);
const keyEvents = parseKeys(keys);

function processorMs(): number {
  const { user, system } = process.cpuUsage();
  return (user + system) / 1000;
}

function hasPicture(pixels: Uint32Array): boolean {
  const colours = new Set<number | undefined>();
  for (let i = 0; i < pixels.length && colours.size < COLOURS_OF_A_PICTURE; i += EVERY_NTH_PIXEL)
    colours.add(pixels[i]);
  return colours.size >= COLOURS_OF_A_PICTURE;
}

function play(jarFile: string): Timing {
  const jar = new Uint8Array(fs.readFileSync(jarFile)).buffer;
  const began = processorMs();
  const machine = new Machine({ jar, width: 240, height: 320, now: OPENING_START_TIME });
  const open = processorMs() - began;
  const bytes = new Uint8Array(machine.pictureBytes);
  const pixels = new Uint32Array(bytes.buffer);
  let nextEvent = 0;
  let worst = 0;
  let first = 0;
  let lastFrame = 0;
  for (let now = 0; now < until && !machine.hasEnded && !machine.fault; now += MIN_STEP_MS) {
    for (let event; (event = keyEvents[nextEvent]) && event[0] <= now; nextEvent++) machine.key(event[1], event[2]);
    const stepBegan = processorMs();
    let idleMs = 0;
    for (let turn = 0; turn < MAX_TURNS_PER_STEP && idleMs <= 0; turn++)
      idleMs = machine.advance(OPENING_START_TIME + now, WORK_PER_TURN);
    worst = Math.max(worst, processorMs() - stepBegan);
    if (!first && machine.frame !== lastFrame) {
      lastFrame = machine.frame;
      machine.pixels(bytes);
      if (hasPicture(pixels)) first = processorMs() - began;
    }
  }
  const timing = {
    name: path.basename(jarFile),
    play: processorMs() - began,
    worst,
    open,
    first,
    frames: machine.frame,
    heap: machine.heapKB,
    fault: machine.fault,
  };
  machine.close();
  return timing;
}

function fastestOf(timings: Timing[]): Timing {
  const least = (valueOf: (timing: Timing) => number) => Math.min(...timings.map(valueOf));
  const play = least((timing) => timing.play);
  return {
    ...must(
      timings.find((timing) => timing.play === play),
      'a run of the game',
    ),
    worst: least((timing) => timing.worst),
    open: least((timing) => timing.open),
    first: least((timing) => timing.first),
  };
}

function describe({ name, play, worst, open, first, frames, heap, fault }: Timing): string {
  return [
    `${name.slice(0, 28).padEnd(28)} play ${play.toFixed(0).padStart(6)} ms`,
    `worst ${worst.toFixed(1).padStart(6)} ms`,
    `open ${open.toFixed(1).padStart(6)} ms`,
    `first picture ${first.toFixed(0).padStart(5)} ms`,
    `${frames} frames`,
    `heap ${heap} KB ${fault}`,
  ].join('  ');
}

const compileBegan = processorMs();
await loadCore(fs.readFileSync(coreFile));
const compile = processorMs() - compileBegan;
const rows = jars.map((jarFile) => {
  const fastest = fastestOf(Array.from({ length: runs }, () => play(jarFile)));
  if (!printsJson) console.log(describe(fastest));
  return fastest;
});
const sum = (valueOf: (timing: Timing) => number) => rows.reduce((total, row) => total + valueOf(row), 0);
const total = {
  compile,
  play: sum((row) => row.play),
  worst: Math.max(...rows.map((row) => row.worst)),
  worstMean: sum((row) => row.worst) / rows.length,
  open: sum((row) => row.open),
  first: sum((row) => row.first),
};
if (printsJson) console.log(JSON.stringify({ total, rows }));
else
  console.log(
    `total play ${total.play.toFixed(0)} ms, worst step ${total.worst.toFixed(1)} ms ` +
      `(mean of games ${total.worstMean.toFixed(1)}), open ${total.open.toFixed(0)} ms, ` +
      `first picture ${total.first.toFixed(0)} ms, compile ${compile.toFixed(0)} ms`,
  );
