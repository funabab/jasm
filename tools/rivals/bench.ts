import path from 'node:path';
import { errorMessage } from '../../web/src/shared/errors.ts';
import { Args } from '../lib/args.ts';
import { launch } from './chrome.ts';
import type { Emulator } from './emulators.ts';
import { ResultFile, chooseEmulators } from './results.ts';

interface Rate {
  rate: number;
  ok: string;
  real: number;
}

const USAGE = `usage: node tools/rivals/bench.ts BENCH.jar OUT.json [--only ID,ID] [--secs 240]
Runs the benchmark tests/games/Bench.java in every web emulator, one after the other. Make the JAR with
python3 tests/emulator/class_library.py --bench BENCH.jar. Needs node tools/website/serve.ts 8123 and
the server of j2me-web on port 8131, and a machine that does nothing else.`;

const args = new Args(USAGE);
const only = args.value('--only');
const longestSeconds = args.number('--secs', 240);
const [jarFile = '', resultFile = ''] = args.expectRest(2);
const jar = path.resolve(jarFile);
const results = new ResultFile(resultFile);

async function runBenchmark(id: string, emulator: Emulator): Promise<void> {
  const { page, close } = await launch();
  const tests: Record<string, Rate> = {};
  const errors: string[] = [];
  let done = false;
  let lastResultAt = 0;
  page.on('console', (message) => {
    for (const [, name = '', rate = '', answer = ''] of message.text().matchAll(/BENCH (\w+) ([\d.]+) (.*)/g)) {
      const now = Date.now();
      const secondsSinceLast = lastResultAt ? (now - lastResultAt) / 1000 : 0;
      lastResultAt = now;
      tests[name] = { rate: +rate, ok: answer.trim(), real: secondsSinceLast };
      console.log(id.padEnd(9), name.padEnd(8), rate, answer, `${secondsSinceLast.toFixed(2)} s`);
    }
    if (/BENCH done/.test(message.text())) done = true;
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
