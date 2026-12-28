import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCore, Machine } from '../../web/src/emulator/machine/machine.ts';
import { isNumber, mapOf } from '../../web/src/shared/guards.ts';
import { Args, must } from '../lib/args.ts';
import { inRoot } from '../lib/paths.ts';

type Rates = Record<string, number>;

const USAGE = `usage: node tools/performance/compare-speed.ts OLD.wasm NEW.wasm... [--rounds 2]
Runs the thirteen tests of tests/games/Bench.java in each build, the builds taking turns, and tells the
pieces of work a second. The best round counts. Needs a computer that does nothing else, and a JDK once.`;
const BENCHMARK = inRoot('.blood', 'bench.jar');
const LONGEST_RUN_MS = 60_000;
const MS_PER_TEST = 250;
const WORK_BETWEEN_CLOCK_READINGS = 20_000;

const args = new Args(USAGE);
const isOneRun = args.has('--one-run');
const rounds = args.number('--rounds', 2);
const builds = args.expectRest(isOneRun ? 1 : 2, isOneRun ? 1 : Infinity);

async function runBenchmark(build: string): Promise<Rates> {
  await loadCore(fs.readFileSync(build));
  const jar = new Uint8Array(fs.readFileSync(BENCHMARK)).buffer;
  const machine = new Machine({
    jar,
    width: 240,
    height: 320,
    now: Date.now(),
    attrs: `Bench-Millis: ${MS_PER_TEST}\n`,
  });
  const latest = Date.now() + LONGEST_RUN_MS;
  let said = '';
  while (!said.includes('BENCH done') && Date.now() < latest && !machine.fault) {
    machine.advance(Date.now(), WORK_BETWEEN_CLOCK_READINGS);
    said += machine.log;
  }
  const rates: Rates = {};
  for (const [, test = '', rate = '', answer = ''] of said.matchAll(/BENCH (\w+) ([\d.]+) (\w+)/g)) {
    if (answer !== 'ok') throw new Error(`${build}: ${test} gives a wrong answer`);
    rates[test] = Number(rate);
  }
  if (!said.includes('BENCH done')) throw new Error(`${build}: the benchmark did not end. ${machine.fault}`);
  return rates;
}

function runApart(build: string): Rates {
  const output = execFileSync(process.execPath, [import.meta.filename, build, '--one-run'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const rates: unknown = JSON.parse(output);
  if (!mapOf(isNumber)(rates)) throw new Error(`${build} gave no rates`);
  return rates;
}

function compare(): void {
  if (!fs.existsSync(BENCHMARK))
    execFileSync('python3', [inRoot('tests/emulator/class_library.py'), '--bench', BENCHMARK], { stdio: 'inherit' });
  const best = new Map<string, Rates>(builds.map((build) => [build, {}]));
  const bestOf = (build: string) => must(best.get(build), build);
  for (let round = 0; round < rounds; round++)
    for (const build of round % 2 ? builds.toReversed() : builds)
      for (const [test, rate] of Object.entries(runApart(build)))
        bestOf(build)[test] = Math.max(bestOf(build)[test] ?? 0, rate);
  const [oldBuild = '', ...newBuilds] = builds;
  console.log(''.padEnd(9), ...builds.map((build) => path.basename(build, '.wasm').slice(0, 10).padStart(10)));
  for (const [test, before] of Object.entries(bestOf(oldBuild))) {
    const shares = newBuilds.map((build) => `${((100 * (bestOf(build)[test] ?? 0)) / before).toFixed(1)}%`);
    console.log(test.padEnd(9), before.toFixed().padStart(10), ...shares.map((share) => share.padStart(10)));
  }
}

if (isOneRun) console.log(JSON.stringify(await runBenchmark(must(builds[0], 'a build'))));
else compare();
