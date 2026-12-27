import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import type { Server, ServerResponse } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { isNumber, isRecord, isString, listOf, recordOf } from '../../web/src/shared/guards.ts';
import type { Guard } from '../../web/src/shared/guards.ts';
import { Args } from '../lib/args.ts';
import { contentTypeOf, readForBrowser } from '../lib/browser-files.ts';
import { DevTools } from '../lib/devtools.ts';
import { inRoot } from '../lib/paths.ts';
import { installSliceProbe } from './slice-probe.ts';
import type { SliceTimes } from './slice-probe.ts';
import type { PlayedGame, StatsAtTime } from './slow-phone-page.ts';

interface Measurement {
  game: string;
  rate: number;
  start: number | null;
  opened: number | null;
  fault: string | undefined;
  shown: number;
  load: number;
  pace: number | null;
  busy: number;
  wakes: number;
  idle: number;
  worst: number;
  p95: number;
}

const USAGE = `usage: node tools/performance/slow-phone.ts [--web DIR] [--rates 1,4,6] [--secs 20] [--json OUT] [--silent]
       GAME.jar...
Measures the web player in Chrome with the processor slowed down by each of the rates.
start    ms from making the player to the first picture with something on it
busy     share of one core that the player's worker takes
wakes    how often a second it wakes up, and "idle", how often it then finds nothing to do
worst    longest slice in ms, and "p95", the 95th percentile
shown    pictures a second that differ from the one before
pace     the game's clock against the real one: under 100 the game runs late
--web takes another copy of web/, --silent plays without sound. CHROME names another browser.`;
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PAGE_SCRIPT = path.join(import.meta.dirname, 'slow-phone-page.ts');
const PAGE = `<!doctype html><meta charset="utf-8"><div id="holder" style="width:240px;height:320px"></div>
<script type="module" src="/page.ts"></script>`;
const LONGEST_WARM_UP_MS = 6000;

const isStats = recordOf<StatsAtTime>({ fps: isNumber, load: isNumber, clock: isNumber, at: isNumber }, {});
const isPlayedGame = recordOf<PlayedGame>(
  { stats: listOf(isStats) },
  { openedAfter: isNumber, shownAfter: isNumber, fault: isString },
);
const isSliceTimes = recordOf<SliceTimes>(
  { span: isNumber, wakes: isNumber, idleWakes: isNumber, busyMs: isNumber, longest: isNumber, p95: isNumber },
  {},
);
const isTarget = recordOf<{ targetId: string }>({ targetId: isString }, {});
const isSession = recordOf<{ sessionId: string }>({ sessionId: isString }, {});
const isEvaluated = recordOf<{ result: Record<string, unknown> }>({ result: isRecord }, {});

const args = new Args(USAGE);
const web = path.resolve(args.value('--web') ?? inRoot('web'));
const rates = (args.value('--rates') ?? '1,4,6').split(',').map(Number);
const seconds = args.number('--secs', 20);
const jsonFile = args.value('--json');
const isSilent = args.has('--silent');
const jars = args.expectRest(1, Infinity);

function sendFile(response: ServerResponse, file: string | undefined): void {
  if (!file || !fs.statSync(file, { throwIfNoEntry: false })?.isFile()) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { 'content-type': contentTypeOf(file), 'cache-control': 'no-store' });
  response.end(readForBrowser(file));
}

function answer(url: string, response: ServerResponse): void {
  const pathname = path.posix.normalize(decodeURIComponent(new URL(url, 'http://localhost').pathname));
  if (pathname === '/') response.writeHead(200, { 'content-type': contentTypeOf('page.html') }).end(PAGE);
  else if (pathname === '/page.ts') sendFile(response, PAGE_SCRIPT);
  else if (pathname.startsWith('/jar/')) sendFile(response, jars[+pathname.slice('/jar/'.length)]);
  else sendFile(response, path.join(web, pathname.replace(/^\/raw(?=\/)/, '')));
}

async function startServer(): Promise<{ server: Server; port: number }> {
  const server = http.createServer((request, response) => answer(request.url ?? '/', response));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('the server has no port');
  return { server, port: address.port };
}

const startChrome = (profile: string): ChildProcess =>
  spawn(
    CHROME,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--autoplay-policy=no-user-gesture-required',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--window-size=400,600',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );

async function connectToChrome(profile: string): Promise<DevTools> {
  const portFile = path.join(profile, 'DevToolsActivePort');
  for (let attempt = 0; attempt < 400; attempt++) {
    await sleep(100);
    const [port, address] = fs.existsSync(portFile) ? fs.readFileSync(portFile, 'utf8').trim().split('\n') : [];
    if (port && address) return DevTools.connect(`ws://127.0.0.1:${port}${address}`);
  }
  throw new Error('Chrome did not start');
}

function expectAnswer<T>(answer: unknown, isExpected: Guard<T>): T {
  if (isExpected(answer)) return answer;
  throw new Error(`Chrome answered something else: ${JSON.stringify(answer)}`);
}

async function openGame(devTools: DevTools, url: string, rate: number) {
  const { targetId } = expectAnswer(await devTools.send('Target.createTarget', { url: 'about:blank' }), isTarget);
  const attached = await devTools.send('Target.attachToTarget', { targetId, flatten: true });
  const { sessionId } = expectAnswer(attached, isSession);
  const send = (method: string, params: object) => devTools.send(method, params, sessionId);
  await send('Emulation.setCPUThrottlingRate', { rate });
  await send('Page.enable', {});
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `(${String(installSliceProbe)})()` });
  await send('Page.navigate', { url });
  return {
    run: (expression: string) => send('Runtime.evaluate', { expression }),
    async read<T>(expression: string, isExpected: Guard<T>): Promise<T> {
      const evaluated = await send('Runtime.evaluate', { expression, returnByValue: true });
      return expectAnswer(expectAnswer(evaluated, isEvaluated).result.value, isExpected);
    },
    close: () => devTools.send('Target.closeTarget', { targetId }),
  };
}

const average = (values: number[]): number => values.reduce((sum, value) => sum + value, 0) / (values.length || 1);

function paceOf(stats: StatsAtTime[]): number | null {
  const [first] = stats;
  const last = stats.at(-1);
  return first && last && last.at > first.at ? ((last.clock - first.clock) * 100) / (last.at - first.at) : null;
}

async function measure(devTools: DevTools, port: number, jarIndex: number, rate: number): Promise<Measurement> {
  const url = `http://127.0.0.1:${port}/?jar=${jarIndex}${isSilent ? '&silent' : ''}`;
  const page = await openGame(devTools, url, rate);
  await sleep(Math.min(LONGEST_WARM_UP_MS, seconds * 300));
  await page.run('sliceProbe.reset()');
  await page.run('playedGame.stats.length = 0');
  await sleep(seconds * 1000);
  const game = await page.read('playedGame', isPlayedGame);
  const slices = await page.read('sliceProbe.read()', isSliceTimes);
  await page.close();
  const perSecond = (count: number) => (count * 1000) / slices.span;
  return {
    game: path.basename(jars[jarIndex] ?? '').replace(/\.jar$/i, ''),
    rate,
    start: game.shownAfter ?? null,
    opened: game.openedAfter ?? null,
    fault: game.fault,
    shown: average(game.stats.map(({ fps }) => fps)),
    load: average(game.stats.map(({ load }) => load)),
    pace: paceOf(game.stats),
    busy: slices.busyMs / slices.span,
    wakes: perSecond(slices.wakes),
    idle: perSecond(slices.idleWakes),
    worst: slices.longest,
    p95: slices.p95,
  };
}

const HEAD = `${'game'.padEnd(28)} rate   start    busy   wakes    idle   worst     p95   shown    pace`;

function describe(measurement: Measurement): string {
  const { game, rate, start, busy, wakes, idle, worst, p95, shown, pace, fault } = measurement;
  const column = (value: number | null, width = 8, places = 0) => (value?.toFixed(places) ?? '-').padStart(width);
  return [
    `${game.slice(0, 27).padEnd(28)} ${column(rate, 3)}x`,
    column(start),
    `${column(busy * 100, 8, 1)}%`,
    column(wakes, 7),
    column(idle),
    column(worst, 8, 1),
    column(p95, 8, 1),
    column(shown, 8, 1),
    column(pace),
    fault ? `  FAULT ${fault}` : '',
  ].join('');
}

const { server, port } = await startServer();
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jasm-phone-'));
const chrome = startChrome(profile);
process.on('exit', () => {
  chrome.kill();
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
});
const devTools = await connectToChrome(profile);
const measurements: Measurement[] = [];
console.log(HEAD);
for (const rate of rates) {
  for (const jarIndex of jars.keys()) {
    const measurement = await measure(devTools, port, jarIndex, rate);
    measurements.push(measurement);
    console.log(describe(measurement));
  }
}
if (jsonFile) fs.writeFileSync(jsonFile, JSON.stringify(measurements, null, 1));
devTools.close();
server.close();
process.exit(0);
