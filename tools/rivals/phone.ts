// The same as chrome.ts in the Chrome of an Android phone: PHONE=<adb serial> makes the other
// tools use it. Open http://localhost:8123/404#rivals on the phone first: that tab alone is
// used, over and over, and what a site has stored is removed afterwards unless it had stored
// something before.
import { spawnSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import { isRecord, isText, listOf, recordOf } from '../../web/src/shared/guards.ts';
import { must } from '../lib/args.ts';
import type { Launched, Tab } from './tab.ts';
const PORT = 9333;
const HOME = 'http://localhost:8123/404#rivals';
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** A key as Chrome wants to have it, and the letter it writes. */
type Stroke = [key: string, code: string, number: number, text?: string];
const KEYS: Record<string, Stroke> = {
  Enter: ['Enter', 'Enter', 13, '\r'],
  ShiftLeft: ['Shift', 'ShiftLeft', 16],
  ShiftRight: ['Shift', 'ShiftRight', 16],
  ' ': [' ', 'Space', 32, ' '],
  ArrowUp: ['ArrowUp', 'ArrowUp', 38],
  ArrowDown: ['ArrowDown', 'ArrowDown', 40],
  ArrowLeft: ['ArrowLeft', 'ArrowLeft', 37],
  ArrowRight: ['ArrowRight', 'ArrowRight', 39],
};
const key = (k: string): Stroke =>
  KEYS[k] ??
  (/\d/.test(k)
    ? [k, 'Digit' + k, k.charCodeAt(0), k]
    : [k, 'Key' + k.toUpperCase(), k.toUpperCase().charCodeAt(0), k]);

/** A page that is open on the phone, one process of its Chrome, and what went wrong in a page. */
interface Listed {
  type: string;
  url: string;
  webSocketDebuggerUrl: string;
}
interface Process {
  pid: string;
  cpu: number;
  tab: boolean;
}
interface Details {
  text: string;
  exception?: { description?: string };
}
const isPage = recordOf<Listed>({ type: isText, url: isText, webSocketDebuggerUrl: isText }, {});
const isDetails = recordOf<Details>(
  { text: isText },
  { exception: recordOf<{ description?: string }>({}, { description: isText }) },
);
const wrong = (d: unknown) => new Error(isDetails(d) ? (d.exception?.description ?? d.text) : 'the page failed');

/** `seek` runs in every page before anything else does. */
export async function phone(serial: string, seek: () => void): Promise<Launched> {
  const adb = (...a: string[]) => spawnSync('adb', ['-s', serial, ...a], { encoding: 'utf8' }).stdout;
  adb('forward', `tcp:${PORT}`, 'localabstract:chrome_devtools_remote');
  for (const p of [8123, 8131, 8132]) adb('reverse', `tcp:${p}`, `tcp:${p}`);
  // A phone left alone turns its screen off, and then nothing is drawn.
  const awake = setInterval(() => spawn('adb', ['-s', serial, 'shell', 'input', 'keyevent', '224']), 15000);
  // A warm phone slows its processor down, by half and more. With COOL=46 everything starts with
  // the skin just below 46 degrees, so that all are slowed alike.
  const COOL = +(process.env.COOL ?? 0);
  const heat = () => {
    const t = adb('shell', 'dumpsys', 'thermalservice');
    return {
      status: +(/Thermal Status: (\d)/.exec(t)?.[1] ?? NaN),
      skin: +(/mValue=([\d.]+), mType=3/.exec(t)?.[1] ?? NaN),
    };
  };
  for (let i = 0; COOL && i < 200; i++) {
    const { status, skin } = heat();
    if (status < 2 && skin < COOL) {
      console.log(`starts at ${skin} degrees, status ${status}`);
      break;
    }
    if (i % 6 === 0) console.log(`cooling: status ${status}, ${skin} degrees`);
    await sleep(10000);
  }
  const open: unknown = await (await fetch(`http://localhost:${PORT}/json/list`)).json();
  const pages: unknown[] = listOf(isRecord)(open) ? open : [];
  const tab = pages.filter(isPage).find((x) => x.type === 'page' && x.url === HOME);
  if (!tab) throw new Error('open ' + HOME + ' on the phone first');
  const ws = new WebSocket(tab.webSocketDebuggerUrl.replace(/\/\/[^/]*/, `//localhost:${PORT}`));
  /** Who waits for an answer, by the number of the question. */
  const asked = new Map<number, { ok(v: unknown): void; no(e: Error): void }>();
  const said: ((m: { text(): string }) => void)[] = [];
  const failed: ((e: Error) => void)[] = [];
  /** How much a site had stored when it was first opened. */
  const origins = new Map<string, number>();
  let n = 0;
  let loaded = () => {};
  await new Promise<void>((r, j) => {
    ws.onopen = () => r();
    ws.onerror = () => j(new Error('no connection to the tab'));
  });
  const send = (method: string, params = {}) =>
    new Promise<unknown>((ok, no) => {
      asked.set(++n, { ok, no });
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  ws.onmessage = ({ data }: MessageEvent<unknown>) => {
    const m: unknown = JSON.parse(String(data));
    if (!isRecord(m)) return;
    if (typeof m.id === 'number') {
      const q = asked.get(m.id);
      asked.delete(m.id);
      if (m.error) q?.no(new Error(isRecord(m.error) ? String(m.error.message) : 'Chrome refused'));
      else q?.ok(m.result);
      return;
    }
    const params = isRecord(m.params) ? m.params : {};
    if (m.method === 'Page.loadEventFired') loaded();
    if (m.method === 'Runtime.consoleAPICalled') {
      const all: unknown = params.args;
      const text = (listOf(isRecord)(all) ? all : []).map((a) => String(a.value ?? a.description ?? '')).join(' ');
      for (const f of said) f({ text: () => text });
    }
    if (m.method === 'Runtime.exceptionThrown') for (const f of failed) f(wrong(params.exceptionDetails));
    if (m.method === 'Page.javascriptDialogOpening') void send('Page.handleJavaScriptDialog', { accept: true });
  };
  for (const d of ['Page', 'Runtime', 'Network']) await send(d + '.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `(${String(seek)})()` });
  const call = <A>(f: (a: A) => unknown, a?: A) => `(${String(f)})(${JSON.stringify(a) ?? 'undefined'})`;
  /** What `source` comes to in the page. Its type is that of the function it was made from: Chrome hands it over as JSON, as Playwright does. */
  const run = async <R>(source: string): Promise<R> => {
    const r = await send('Runtime.evaluate', {
      expression: source,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    });
    if (!isRecord(r) || r.exceptionDetails) throw wrong(isRecord(r) ? r.exceptionDetails : r);
    const { value } = isRecord(r.result) ? r.result : {};
    return new Promise<R>((ok) => {
      const hand: { over(v: unknown): void } = { over: ok };
      hand.over(value);
    });
  };
  const evaluate = <R, A>(f: (a: A) => R | Promise<R>, a?: A) => run<R>(call(f, a));
  const until = async <A>(f: (a: A) => unknown, a: A, o: { timeout?: number } = {}) => {
    for (const end = Date.now() + (o.timeout ?? 30000); Date.now() < end; await sleep(100))
      if (await evaluate(f, a).catch(() => 0)) return;
    throw new Error('waited in vain');
  };
  /** Has the tab load a page, `url` or the same once more, and waits for it. */
  const load = async (method: string, params: { url?: string }, timeout = 60000) => {
    const done = new Promise<void>((r) => {
      loaded = r;
    });
    const late = sleep(timeout).then(() => {
      throw new Error('the page did not load: ' + (params.url ?? 'once more'));
    });
    late.catch(() => {}); // nobody waits for it when the page has come, or cannot
    const e = await send(method, params);
    if (isRecord(e) && e.errorText) throw new Error(String(e.errorText));
    await Promise.race([done, late]);
  };
  function on(what: 'console', f: (m: { text(): string }) => void): void;
  function on(what: 'pageerror', f: (e: Error) => void): void;
  function on(...[what, f]: ['console', (typeof said)[number]] | ['pageerror', (typeof failed)[number]]) {
    if (what === 'console') said.push(f);
    else failed.push(f);
  }
  const stroke = (type: 'keyDown' | 'keyUp', k: string) => {
    const [a, code, c, text] = key(k);
    return send('Input.dispatchKeyEvent', {
      type,
      key: a,
      code,
      windowsVirtualKeyCode: c,
      ...(type === 'keyDown' && text && { text }),
    });
  };
  const p: Tab = {
    on,
    waitForTimeout: sleep,
    evaluate,
    addInitScript: <A>(f: (a: A) => void, a: A) =>
      send('Page.addScriptToEvaluateOnNewDocument', { source: call(f, a) }),
    reload: () => load('Page.reload', {}),
    async goto(url, o = {}) {
      await load('Page.navigate', { url }, o.timeout);
      const { origin } = new URL(url);
      if (!origins.has(origin))
        origins.set(
          origin,
          await p
            .evaluate(async (): Promise<number> => (await indexedDB.databases()).length + localStorage.length)
            .catch(() => 1),
        );
    },
    waitForFunction: until,
    // `:not(:empty)` and the like work; what is waited for counts when it is there, or, with `visible`, when it has a size.
    waitForSelector: (s, o = {}) =>
      until(
        (x) => {
          const e = document.querySelector(x.q);
          return !!e && (!x.seen || e.getClientRects().length > 0);
        },
        { q: s, seen: o.state === 'visible' },
        o,
      ),
    isVisible: (s) => evaluate((x) => !!document.querySelector(x)?.getClientRects().length, s),
    $: (s) => evaluate((x) => !!document.querySelector(x), s),
    $$eval: (s, f) => run(`(${String(f)})([...document.querySelectorAll(${JSON.stringify(s)})])`),
    getAttribute: (s, a) =>
      evaluate(
        (x) => {
          const e = document.querySelector(x.q);
          if (!e) throw new Error(`there is no ${x.q}`);
          return e.getAttribute(x.a);
        },
        { q: s, a },
      ),
    click: (s) =>
      evaluate((q) => {
        const e = document.querySelector(q);
        if (!(e instanceof HTMLElement)) throw new Error(`there is no ${q}`);
        e.click();
      }, s),
    selectOption: (s, v) =>
      evaluate(
        (x) => {
          const e = document.querySelector(x.q);
          if (!(e instanceof HTMLSelectElement)) throw new Error(`there is no ${x.q}`);
          const one = [...e.options].find((o) => o.text === x.v || o.value === x.v);
          if (!one) throw new Error(`${x.q} has no ${x.v}`);
          e.value = one.value;
          e.dispatchEvent(new Event('change', { bubbles: true }));
        },
        { q: s, v },
      ),
    /** The file is made in the page: Chrome may not read other apps' files. */
    setInputFiles: (s, file) =>
      evaluate(
        (x) => {
          const b = Uint8Array.from(atob(x.bytes), (c) => c.charCodeAt(0));
          const t = new DataTransfer();
          const e = document.querySelector(x.q);
          if (!(e instanceof HTMLInputElement)) throw new Error(`there is no ${x.q}`);
          t.items.add(new File([b], x.name, { type: 'application/java-archive' }));
          e.files = t.files;
          e.dispatchEvent(new Event('input', { bubbles: true }));
          e.dispatchEvent(new Event('change', { bubbles: true }));
        },
        { q: s, name: must(file.split('/').pop(), 'the name of the JAR'), bytes: fs.readFileSync(file, 'base64') },
      ),
    async screenshot({ path }) {
      const r = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path, Buffer.from(must(isRecord(r) && isText(r.data) ? r.data : null, 'a picture'), 'base64'));
    },
    keyboard: { down: (k) => stroke('keyDown', k), up: (k) => stroke('keyUp', k) },
  };
  /** Processor seconds and memory (PSS) of Chrome's own and GPU processes and of the busiest tab, which is this one while a game runs. */
  let before = new Map<string, number>();
  const cost = async () => {
    const all = adb(
      'shell',
      'for p in $(pgrep -f com.android.chrome); do echo "$(cat /proc/$p/stat) | $(tr "\\0" " " < /proc/$p/cmdline)"; done',
    )
      .split('\n')
      .filter(Boolean)
      .map((l): Process => {
        const f = l.slice(l.lastIndexOf(')', l.indexOf(' | ')) + 2).split(' ');
        const [pid = ''] = l.split(' ');
        return { pid, cpu: (+(f[11] ?? NaN) + +(f[12] ?? NaN)) / 100, tab: /sandboxed/.test(l.split(' | ')[1] ?? '') };
      });
    const spent = (x: Process) => x.cpu - (before.get(x.pid) ?? 0);
    const busy = must(all.filter((x) => x.tab).sort((a, b) => spent(b) - spent(a))[0], 'a tab of Chrome on the phone');
    const mine = [...all.filter((x) => !x.tab), busy];
    before = new Map(all.map((x) => [x.pid, x.cpu]));
    const held = (x: Process) =>
      +(/TOTAL PSS:\s+(\d+)/.exec(adb('shell', 'dumpsys', 'meminfo', x.pid))?.[1] ?? 0) / 1024;
    return {
      cpu: mine.reduce((s, x) => s + x.cpu, 0),
      memory: (types?: string[]) => Math.round((types?.length === 1 ? [busy] : mine).reduce((s, x) => s + held(x), 0)),
    };
  };
  const close = async () => {
    clearInterval(awake);
    await send('Page.navigate', { url: HOME });
    await sleep(500);
    for (const [origin, had] of origins)
      if (!had) await send('Storage.clearDataForOrigin', { origin, storageTypes: 'all' }).catch(() => {});
    ws.close();
  };
  return { page: p, cost, close };
}
