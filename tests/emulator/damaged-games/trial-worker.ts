import fs from 'node:fs';
import { parentPort, workerData } from 'node:worker_threads';
import { must } from '../../../tools/lib/args.ts';
import { loadCore, Machine, probeJar } from '../../../web/src/emulator/machine/machine.ts';
import { errorMessage } from '../../../web/src/shared/errors.ts';
import { isWorkerOptions, isTrialRequest, TRIAL_STEP } from './trial.ts';
import type { TrialRequest } from './trial.ts';

const START_MS = 1e12;
const PLAYED_MS = 6000;
const PATIENCE_MS = 700;
const WORK_IN_ONE_CALL = 20_000;
const HOST_SHOWS_PHONE_SCREENS = 32;
const KEYS = [-5, -6, -2, -1, 53, -7, -3, -4];
const PLACE_IN_STACK = /at (?:async )?([^\s(]+) \((wasm|file)[^)]*?(?:wasm-function\[(\d+)\]|([\w.-]+\.[jt]s:\d+))/g;
const PASSED_BY_EVERY_PANIC = /panic|abort|blood_rt|blood_trap|unreachable/i;

const nameOfBloodFunction = (symbol: string) =>
  symbol
    .replace(/^.*?\.tmp\./, '')
    .replace(/^blood\$(jasm_jasm\.)?/, '')
    .replace(/\$[0-9a-f]{32}$/, '');

function describePlace([, name = '', , functionNumber, scriptLine]: RegExpExecArray): string {
  if (scriptLine) return `${name} ${scriptLine}`;
  return name.startsWith('wasm') ? `#${functionNumber}` : nameOfBloodFunction(name);
}

function describeCrash(error: unknown): string {
  if (!(error instanceof Error)) return errorMessage(error);
  const cause = error.name === 'RuntimeError' ? error.message : `${error.name} ${error.message}`;
  const innermost = [...(error.stack ?? '').matchAll(PLACE_IN_STACK)]
    .map(describePlace)
    .filter((name) => !PASSED_BY_EVERY_PANIC.test(name))
    .slice(0, 5);
  return `${cause} @ ${innermost.join(' < ')}`.replace(/\s+/g, ' ');
}

const port = must(parentPort, 'the way back from a worker');
const options: unknown = workerData;
if (!isWorkerOptions(options)) throw new Error('a worker needs its module and its step');
const { wasm, step } = options;
await loadCore(fs.readFileSync(wasm));

function play({ jar, number }: TrialRequest): string {
  step[0] = TRIAL_STEP.manifest;
  probeJar(jar);
  step[0] = TRIAL_STEP.opening;
  const machine = new Machine({ jar, width: 240, height: 320, now: START_MS, zone: 0 });
  const hostShowsScreens = number % 2 === 1;
  machine.hostFeatures = hostShowsScreens ? HOST_SHOWS_PHONE_SCREENS : 0;
  step[0] = TRIAL_STEP.playing;
  const end = performance.now() + PATIENCE_MS;
  const isPlaying = () => performance.now() < end && !machine.fault && !machine.hasEnded;
  for (let now = START_MS, round = 1; now < START_MS + PLAYED_MS && isPlaying(); round++) {
    now += Math.max(1, Math.min(machine.advance(now, WORK_IN_ONE_CALL), 50));
    if (round % 16 === 0) {
      const press = round >> 4;
      machine.key(must(KEYS[(press >> 1) % KEYS.length], 'a key'), press % 2 === 0);
    }
    if (round % 8 === 0) {
      machine.changedPicture();
      if (hostShowsScreens) void machine.screenJson;
    }
  }
  if (machine.fault) return `fault: ${machine.fault}`;
  return machine.hasEnded ? 'ended' : 'runs';
}

port.on('message', (request: unknown) => {
  if (!isTrialRequest(request)) throw new Error('a worker takes a file and its number');
  let result: string;
  try {
    result = play(request);
  } catch (e) {
    result = `CRASH ${describeCrash(e)}`;
  }
  port.postMessage(result);
});
port.postMessage('ready');
