import path from 'node:path';
import { errorMessage } from '../../web/src/shared/errors.ts';
import { Args } from '../lib/args.ts';
import { launch } from './chrome.ts';
import type { Emulator } from './emulators.ts';
import { ResultFile, chooseEmulators } from './results.ts';

interface Rate {
  rate: number;
  rateByGameClock: number;
  ok: string;
}

interface ClockReading {
  gameClock: number;
  realClock: number;
}

const RESULT = /BENCH (\w+) ([\d.]+) (\w+) at (\d+)/g;
const USAGE = `usage: node tools/rivals/bench.ts BENCH.jar OUT.json [--only ID,ID] [--secs 240]
Runs the benchmark tests/games/Bench.java in every web emulator, one after the other. Make the JAR with
python3 tests/emulator/class_library.py --bench BENCH.jar. Needs node tools/website/serve.ts 8123, the
server of j2me-web on port 8131, for the package node tools/website/serve.ts 8132 --site sdk/dist, and a
machine that does nothing else. Rates count real seconds: a player may let a game's clock run late, and
the rate by that clock would come out too high.`;

const args = new Args(USAGE);
const only = args.value('--only');
const longestSeconds = args.number('--secs', 240);
const [jarFile = '', resultFile = ''] = args.expectRest(2);
const jar = path.resolve(jarFile);
const results = new ResultFile(resultFile);

const speedOfGameClock = (from: ClockReading, to: ClockReading): number =>
  (to.gameClock - from.gameClock) / (to.realClock - from.realClock);

async function runBenchmark(id: string, emulator: Emulator): Promise<void> {
  const { page, close } = await launch();
  const tests: Record<string, Rate> = {};
  const errors: string[] = [];
  let done = false;
  let last: ClockReading | null = null;
  page.on('console', (message) => {
    const now = Date.now();
    const text = message.text();
    const begin = /BENCH begins (\d+)/.exec(text)?.[1];
    if (begin) last = { gameClock: Number(begin), realClock: now };
    for (const [, name = '', rate = '', answer = '', clock = ''] of text.matchAll(RESULT)) {
      const reading = { gameClock: Number(clock), realClock: now };
      const clockSpeed = last ? speedOfGameClock(last, reading) : 1;
      last = reading;
      tests[name] = { rate: Number(rate) * clockSpeed, rateByGameClock: Number(rate), ok: answer };
      console.log(id.padEnd(9), name.padEnd(8), tests[name].rate.toFixed(2), answer, `clock ${clockSpeed.toFixed(3)}`);
    }
    if (/BENCH done/.test(text)) done = true;
  });
  page.on('pageerror', (error) => errors.push(error.message.slice(0, 200)));
  try {
    await page.goto(emulator.url, { timeout: 60000 });
    await emulator.ready?.(page);
    await emulator.open(page, jar, { size: '240x320', logsToConsole: true, swift: true });
    for (let second = 0; second < longestSeconds && !done; second++) await page.waitForTimeout(1000);
  } catch (e) {
    errors.push(errorMessage(e).slice(0, 300));
  }
  await page.screenshot({ path: results.screenshotOf(id) }).catch(() => {});
  if (!done) console.log(id, 'did not finish', errors.slice(0, 3));
  results.save(id, { done, tests, errors: errors.slice(0, 5) });
  await close();
}

for (const [id, emulator] of chooseEmulators(only)) await runBenchmark(id, emulator);
