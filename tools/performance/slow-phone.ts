// Measures the web player in Chrome with the processor slowed down, to stand in for a phone.
// usage: node tools/performance/slow-phone.ts [--web DIR] [--rates 1,4,6] [--secs 20] [--json OUT] GAME.jar...
//
// Throttling only approximates a phone: it stretches time on a desktop core, and says nothing
// about a phone's memory, graphics chip or heat. Chrome slows only a page's own thread, not its
// workers, so here the worker's code runs on the page thread (same code, same messages). Each game
// runs in a fresh page through web/src/emulator/player/player.ts. Reported per game and rate:
//   start    milliseconds from making the player to the first picture with something on it
//   busy     share of one core the worker spent in its slices
//   wakes    how often a second the worker woke up, and how many of those found nothing to do
//   worst    longest slice in milliseconds, and the 95th percentile
//   shown    pictures a second that differed from the one before
//   pace     the phone's clock against the real one, in hundredths: under 100 the game runs late
// JARs are read from where they lie and handed to the page; nothing is copied or uploaded.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { isNumber, isRecord, isText, listOf, recordOf } from '../../web/src/shared/guards.ts';
import type { Is } from '../../web/src/shared/guards.ts';
import { Args } from '../lib/args.ts';
import { plain } from '../lib/strip-types.ts';

const args = new Args();
const root = path.resolve(args.value('--web') ?? path.resolve(import.meta.dirname, '../../web'));
const rates = args.value('--rates') ?? '1,4,6';
const secs = args.number('--secs', 20);
const json = args.value('--json');
const silent = args.value('--silent');
const jars = args.rest;
if (!jars.length || jars.some((j) => j.startsWith('--'))) {
  console.error(
    'usage: node tools/performance/slow-phone.ts [--web DIR] [--rates 1,4,6] [--secs 20] [--json OUT] GAME.jar...',
  );
  process.exit(2);
}
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const PAGE = `<!doctype html><meta charset="utf-8"><div id="h" style="width:240px;height:320px"></div><script type="module">
// The worker's code on this thread: Chrome's throttling does not reach real workers.
const there = new MessageChannel(), back = new MessageChannel();
self.postMessage = (m, t) => back.port2.postMessage(m, Array.isArray(t) ? t : []);
const Real = window.Worker;
window.Worker = class {
  constructor(url, o) { if (!String(url).endsWith('/player-worker.ts')) return new Real(url, o); // the helper that opens a game stays a real worker
    this.ready = import(url); back.port1.onmessage = (e) => this.onmessage?.(e); there.port1.onmessage = (e) => window.onmessage?.(e); }
  postMessage(m, t) { this.ready.then(() => there.port2.postMessage(m, t ?? [])); }
  terminate() {}
};
const { Player } = await import('/src/emulator/player/player.ts');
const q = new URLSearchParams(location.search), r = window.__r = { stats: [], began: performance.now() };
const jar = await (await fetch('/__jar/' + q.get('jar'))).arrayBuffer();
r.began = performance.now();
const p = window.__p = new Player(document.getElementById('h'), { jar, width: 240, height: 320, silent: q.get('silent') === '1' });
p.on('opened', () => { r.opened = performance.now() - r.began; });
p.on('lively', () => { r.lively = performance.now() - r.began; });
p.on('stats', ({ fps, load, clock }) => r.stats.push({ fps, load, clock, at: performance.now() }));
p.on('state', (s) => { if (s.fault) r.fault = s.fault; });
// The keys a player would try to get past the menus: fire, then the left soft key, in turn.
let n = 0;
setInterval(() => { const k = ['fire', 'softl', '5', 'down'][n++ % 4]; p.press(k, 'bench', true); setTimeout(() => p.press(k, 'bench', false), 120); }, 1500);
</script>`;

// Wraps the worker's timers before its own code runs, so both old and new players are measured alike.
const PROBE = `(() => {
  const b = self.__b = { n: 0, idle: 0, busy: 0, worst: 0, all: [], from: performance.now() };
  const timed = (f) => function (...a) { const t = performance.now(); try { return f.apply(this, a); } finally { const d = performance.now() - t; b.n++; b.busy += d; if (d < 0.05) b.idle++; if (d > b.worst) b.worst = d; if (b.all.length < 200000) b.all.push(d); } };
  const raf = self.requestAnimationFrame?.bind(self), st = self.setTimeout.bind(self);
  if (raf) self.requestAnimationFrame = (f) => raf(timed(f));
  self.setTimeout = (f, ms, ...a) => st(timed(f), ms, ...a);
  self.__reset = () => { b.n = b.idle = b.busy = b.worst = 0; b.all = []; b.from = performance.now(); };
  self.__read = () => { const s = b.all.slice().sort((x, y) => x - y), span = performance.now() - b.from; return { span, n: b.n, idle: b.idle, busy: b.busy, worst: b.worst, p95: s[Math.floor(s.length * 0.95)] ?? 0 }; };
})()`;

const types: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript',
  ts: 'text/javascript',
  css: 'text/css',
  json: 'application/json',
  wasm: 'application/wasm',
  bin: 'application/octet-stream',
};
const server = http.createServer((q, r) => {
  const u = new URL(q.url ?? '/', 'http://x');
  if (u.pathname === '/__bench.html') {
    r.writeHead(200, { 'content-type': types.html }).end(PAGE);
    return;
  }
  if (u.pathname.startsWith('/__jar/')) {
    const jar = jars[+u.pathname.slice(7)];
    if (jar === undefined) {
      r.writeHead(404).end();
      return;
    }
    r.writeHead(200, { 'content-type': 'application/octet-stream' }).end(fs.readFileSync(jar));
    return;
  }
  const f = path.join(root, path.normalize(decodeURIComponent(u.pathname)));
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) {
    r.writeHead(404).end();
    return;
  }
  r.writeHead(200, {
    'content-type': types[f.split('.').pop() ?? ''] ?? 'application/octet-stream',
    'cache-control': 'no-store',
  });
  r.end(plain(f));
});
await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
const address = server.address();
if (!address || typeof address === 'string') throw new Error('the server has no port');
const { port } = address;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jasm-phone-'));
const proc = spawn(
  chrome,
  [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${dir}`,
    '--no-first-run',
    '--autoplay-policy=no-user-gesture-required',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--window-size=400,600',
    'about:blank',
  ],
  { stdio: process.env.PHONE_DEBUG ? 'inherit' : 'ignore' },
);
const stop = () => {
  try {
    proc.kill();
  } catch {
    /* gone */
  }
  server.close();
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    /* busy */
  }
};
process.on('exit', stop);
let ws: string | undefined;
for (let i = 0; i < 400 && !ws; i++) {
  await new Promise((ok) => setTimeout(ok, 100));
  try {
    const [p, w] = fs.readFileSync(path.join(dir, 'DevToolsActivePort'), 'utf8').trim().split('\n');
    ws = `ws://127.0.0.1:${p}${w}`;
  } catch {
    /* not yet */
  }
}
if (!ws) {
  console.error('Chrome did not start');
  process.exit(1);
}
const sock = new WebSocket(ws);
await new Promise((ok, no) => {
  sock.onopen = ok;
  sock.onerror = no;
});
let id = 0;
const waits = new Map<number, { ok: (v: unknown) => void; no: (e: Error) => void }>();
const hooks: ((m: Record<string, unknown>) => void)[] = [];
sock.onmessage = ({ data }: MessageEvent<unknown>) => {
  const m: unknown = JSON.parse(String(data));
  if (!isRecord(m)) return;
  if (isNumber(m.id)) {
    const w = waits.get(m.id);
    waits.delete(m.id);
    if (m.error) w?.no(new Error(isRecord(m.error) ? String(m.error.message) : 'Chrome refused'));
    else w?.ok(m.result);
  } else for (const h of hooks) h(m);
};
const send = (method: string, params: object = {}, sessionId?: string) =>
  new Promise<unknown>((ok, no) => {
    waits.set(++id, { ok, no });
    sock.send(JSON.stringify({ id, method, params, sessionId }));
  });
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
/** `v` when it `is` what Chrome was asked for. */
function answered<T>(v: unknown, is: Is<T>, what: string): T {
  if (is(v)) return v;
  throw new Error(`Chrome has no ${what}: ${JSON.stringify(v)}`);
}
const isTarget = recordOf<{ targetId: string }>({ targetId: isText }, {});
const isSession = recordOf<{ sessionId: string }>({ sessionId: isText }, {});
const isResult = recordOf<{ result: Record<string, unknown> }>({ result: isRecord }, {});

/** What the page counted: `clock` is missing where the player is an old one. */
interface Count {
  fps: number;
  load: number;
  clock?: number;
  at: number;
}
/** What PAGE keeps in `window.__r`. */
interface Told {
  stats: Count[];
  opened?: number;
  lively?: number;
  fault?: string;
}
/** What `__read` of PROBE gives. */
interface Slices {
  span: number;
  n: number;
  idle: number;
  busy: number;
  worst: number;
  p95: number;
}
const isCount = recordOf<Count>({ fps: isNumber, load: isNumber, at: isNumber }, { clock: isNumber });
const isTold = recordOf<Told>({ stats: listOf(isCount) }, { opened: isNumber, lively: isNumber, fault: isText });
const isSlices = recordOf<Slices>(
  { span: isNumber, n: isNumber, idle: isNumber, busy: isNumber, worst: isNumber, p95: isNumber },
  {},
);

async function measure(jar: number, rate: number) {
  const { targetId } = answered(await send('Target.createTarget', { url: 'about:blank' }), isTarget, 'page');
  const { sessionId: page } = answered(
    await send('Target.attachToTarget', { targetId, flatten: true }),
    isSession,
    'session',
  );
  const worker = page;
  await send('Emulation.setCPUThrottlingRate', { rate }, page);
  await send('Page.enable', {}, page);
  await send('Page.addScriptToEvaluateOnNewDocument', { source: PROBE }, page);
  await send(
    'Page.navigate',
    { url: `http://127.0.0.1:${port}/__bench.html?jar=${jar}${silent ? '&silent=1' : ''}` },
    page,
  );
  const read = async (expression: string, s: string) =>
    answered(await send('Runtime.evaluate', { expression, returnByValue: true }, s), isResult, 'result').result.value;
  const parsed = async <T>(expression: string, s: string, is: Is<T>, what: string): Promise<T> => {
    const v: unknown = JSON.parse(String(await read(`JSON.stringify(${expression})`, s)));
    return answered(v, is, what);
  };
  // Start-up is measured from the cold page; the steady numbers skip the first seconds.
  const warm = Math.min(6000, secs * 300);
  await sleep(warm);
  if (worker) await read('self.__reset()', worker);
  await read('window.__r.stats.length = 0', page);
  await sleep(secs * 1000);
  const r = await parsed('window.__r', page, isTold, 'account of the game');
  const b = worker ? await parsed('self.__read()', worker, isSlices, 'account of the worker') : null;
  if (process.env.PHONE_EVAL) console.error(await read(process.env.PHONE_EVAL, page));
  await send('Target.closeTarget', { targetId });
  const mean = (k: 'fps' | 'load') => (r.stats.length ? r.stats.reduce((a, s) => a + s[k], 0) / r.stats.length : 0);
  return {
    start: r.lively ?? null,
    opened: r.opened ?? null,
    fault: r.fault,
    shown: mean('fps'),
    load: mean('load'),
    pace: pace(r.stats),
    throttled: !!worker,
    busy: b ? b.busy / b.span : null,
    wakes: b ? (b.n * 1000) / b.span : null,
    idle: b ? (b.idle * 1000) / b.span : null,
    worst: b?.worst ?? null,
    p95: b?.p95 ?? null,
  };
}

// How fast the phone's clock ran against the real one: 100 is on time.
function pace(s: Count[]) {
  const a = s[0];
  const b = s[s.length - 1];
  return a?.clock != null && b?.clock != null && b.at > a.at ? ((b.clock - a.clock) * 100) / (b.at - a.at) : null;
}
const out: ({ game: string; rate: number } & Awaited<ReturnType<typeof measure>>)[] = [];
const f = (v: number | null, d = 0) => (v == null ? '-' : v.toFixed(d)).padStart(8);
console.log(`${'game'.padEnd(28)} rate   start    busy   wakes    idle   worst     p95   shown    pace`);
for (const rate of rates.split(',').map(Number)) {
  for (const [j, jar] of jars.entries()) {
    const r = await measure(j, rate);
    const name = path
      .basename(jar)
      .replace(/\.jar$/i, '')
      .slice(0, 27);
    out.push({ game: name, rate, ...r });
    console.log(
      `${name.padEnd(28)} ${String(rate).padStart(3)}x${f(r.start)}${f(r.busy == null ? null : r.busy * 100, 1)}%${f(r.wakes).slice(1)}${f(r.idle)}${f(r.worst, 1)}${f(r.p95, 1)}${f(r.shown, 1)}${f(r.pace)}${r.fault ? '  FAULT ' + r.fault : ''}`,
    );
  }
}
if (json) fs.writeFileSync(json, JSON.stringify(out, null, 1));
stop();
process.exit(0);
