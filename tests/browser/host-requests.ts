// Tries the web player as a host: runs tests/games/Probe.java in headless Chrome, where the game's
// files are the browser's (OPFS) and its camera is Chrome's test pattern, never a real one.
// usage: python3 tests/emulator/class_library.py --probe .blood/probe.jar && node tests/browser/host-requests.ts .blood/probe.jar
//
// Prints the game's `ok` and `FAIL` lines and then checks from outside: that the viewfinder is on
// the screen where the game put it, that a page out of sight stops the game, and that it runs on
// when told to keep going in the background. Exits 1 if anything failed.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { isNumber, isRecord, isString, isStringList, listOf, recordOf } from '../../web/src/shared/guards.ts';
import type { Guard } from '../../web/src/shared/guards.ts';
import { readForBrowser } from '../../tools/lib/browser-files.ts';

const jar = process.argv[2];
if (!jar) {
  console.error('usage: node tests/browser/host-requests.ts PROBE.jar');
  process.exit(2);
}
const root = path.resolve(import.meta.dirname, '../../web');
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const PAGE = `<!doctype html><meta charset="utf-8"><div id="h" style="width:240px;height:320px"></div><script type="module">
const { Player } = await import('/src/emulator/player/player.ts');
const r = window.__r = { log: '', fps: [] };
const jar = await (await fetch('/__jar')).arrayBuffer();
const p = window.__p = new Player(document.getElementById('h'), { jar, width: 240, height: 320, silent: true, filesFolder: 'probe', systemProperties: { 'probe.files': 'yes', 'probe.camera': 'yes' } });
p.on('state', (s) => { if (s.fault) r.fault = s.fault; });
p.on('stats', (s) => { r.fps.push(s.fps); r.clock = s.clock; });
setInterval(async () => { r.log += await p.request('log'); }, 200);
// Stands in for the tab going out of sight and coming back.
window.__hide = (on) => { Object.defineProperty(document, 'hidden', { get: () => on, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); };
// The colours in a part of the screen, and whether a spot outside it is the game's own.
window.__look = async () => {
  const { pixels: px, width: w } = await p.request('screenshot'), at = (x, y) => (px[(y * w + x) * 4 + 2] << 16) | (px[(y * w + x) * 4 + 1] << 8) | px[(y * w + x) * 4];
  const seen = new Set();
  for (let y = 30; y < 120; y += 3) for (let x = 20; x < 140; x += 3) seen.add(at(x, y));
  return { colours: seen.size, outside: [at(10, 10), at(150, 60), at(60, 130)].map((c) => c.toString(16)) };
};
</script>`;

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
  if (u.pathname === '/__host.html') {
    r.writeHead(200, { 'content-type': types.html }).end(PAGE);
    return;
  }
  if (u.pathname === '/__jar') {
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
  r.end(readForBrowser(f));
});
await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
const address = server.address();
if (!address || typeof address === 'string') throw new Error('the server has no port');
const { port } = address;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jasm-webhost-'));
const proc = spawn(
  chrome,
  [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${dir}`,
    '--no-first-run',
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--window-size=400,600',
    'about:blank',
  ],
  { stdio: 'ignore' },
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
const errors: string[] = [];
interface Thrown {
  exceptionDetails: { text: string; exception?: { description?: string } };
}
const isThrown = recordOf<Thrown>(
  {
    exceptionDetails: recordOf<Thrown['exceptionDetails']>(
      { text: isString },
      { exception: recordOf<{ description?: string }>({}, { description: isString }) },
    ),
  },
  {},
);
sock.onmessage = ({ data }: MessageEvent<unknown>) => {
  const m: unknown = JSON.parse(String(data));
  if (!isRecord(m)) return;
  if (isNumber(m.id)) {
    const w = waits.get(m.id);
    waits.delete(m.id);
    if (m.error) w?.no(new Error(isRecord(m.error) ? String(m.error.message) : 'Chrome refused'));
    else w?.ok(m.result);
  } else if (m.method === 'Runtime.exceptionThrown') {
    const { params } = m;
    errors.push(
      isThrown(params)
        ? (params.exceptionDetails.exception?.description ?? params.exceptionDetails.text)
        : JSON.stringify(params),
    );
  }
};
const send = (method: string, params: object = {}, sessionId?: string) =>
  new Promise<unknown>((ok, no) => {
    waits.set(++id, { ok, no });
    sock.send(JSON.stringify({ id, method, params, sessionId }));
  });
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
/** `v` when it `is` what Chrome was asked for. */
function answered<T>(v: unknown, is: Guard<T>, what: string): T {
  if (is(v)) return v;
  throw new Error(`Chrome has no ${what}: ${JSON.stringify(v)}`);
}
const isTarget = recordOf<{ targetId: string }>({ targetId: isString }, {});
const isSession = recordOf<{ sessionId: string }>({ sessionId: isString }, {});
const isResult = recordOf<{ result: Record<string, unknown> }>({ result: isRecord }, {});

const { targetId } = answered(await send('Target.createTarget', { url: 'about:blank' }), isTarget, 'page');
const { sessionId: page } = answered(
  await send('Target.attachToTarget', { targetId, flatten: true }),
  isSession,
  'session',
);
await send('Runtime.enable', {}, page);
await send('Page.enable', {}, page);
await send('Page.navigate', { url: `http://127.0.0.1:${port}/__host.html` }, page);
const read = async (expression: string) =>
  answered(
    await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, page),
    isResult,
    'result',
  ).result.value;
/** What `window.__look` tells. */
interface Look {
  colours: number;
  outside: string[];
}
const isLook = recordOf<Look>({ colours: isNumber, outside: isStringList }, {});
const isNumbers = listOf(isNumber);
let log = '';
for (let i = 0; i < 150 && !/^done$/m.test(log); i++) {
  await sleep(200);
  log = String((await read('window.__r?.log ?? ""')) ?? '');
}
const lines = log.split('\n').filter((l) => /^(ok|FAIL|done)\b/.test(l) || /uncaught/i.test(l));
const say = (name: string, good: boolean, note = '') =>
  lines.push(`${good ? 'ok' : 'FAIL'} ${name}${good ? '' : ' ' + note}`);
if (/^done$/m.test(log)) {
  await sleep(1500);
  const look = answered(await read('window.__look()'), isLook, 'look at the screen');
  say('screen.viewfinder', look.colours >= 4 && look.outside.every((c) => c === '203040'), JSON.stringify(look));
  // Pictures shown in a second, as the worker counts them.
  const shown = async () => {
    await read('window.__r.fps.length = 0');
    await sleep(1600);
    const f = answered(await read('window.__r.fps'), isNumbers, 'count of pictures');
    return f.length ? Math.max(...f) : 0;
  };
  const clock = async () => {
    const c = await read('window.__r.clock');
    return isNumber(c) ? c : NaN;
  };
  // How long the game itself went on in as much time. Behind another page it draws nothing, whether it runs or not.
  const ran = async () => {
    const from = await clock();
    await sleep(1600);
    return (await clock()) - from;
  };
  const seen = await shown();
  await read('window.__hide(true)');
  await sleep(500);
  const hidden = await shown();
  await read('window.__p.configure({ runsInBackground: true })');
  await sleep(500);
  const running = await ran();
  await read('window.__p.configure({ runsInBackground: false })');
  await sleep(500);
  const stopped = await ran();
  await read('window.__hide(false)');
  await sleep(500);
  const back = await shown();
  say('sight.hidden', seen > 1 && hidden === 0 && back > 1, JSON.stringify({ seen, hidden, back }));
  say('sight.background', running > 1000 && stopped === 0, JSON.stringify({ running, stopped }));
}
const fault = String((await read('window.__r?.fault ?? ""')) ?? '');
for (const l of lines) console.log(l);
for (const e of errors) console.log('page error: ' + e);
if (fault) console.log('fault: ' + fault);
const bad =
  lines.filter((l) => !l.startsWith('ok ') && l !== 'done').length +
  errors.length +
  (fault ? 1 : 0) +
  (lines.includes('done') ? 0 : 1);
console.log(
  bad
    ? `webhost: ${bad} failed${lines.includes('done') ? '' : ', and the game did not finish'}`
    : `webhost: ${lines.filter((l) => l.startsWith('ok ')).length} passed`,
);
stop();
process.exit(bad ? 1 : 0);
