// The same as chrome.mjs in the Chrome of an Android phone: PHONE=<adb serial> makes the other
// tools use it. Open http://localhost:8123/404#rivals on the phone first: that tab alone is
// used, over and over, and what a site has stored is removed afterwards unless it had stored
// something before.
import { spawnSync, spawn } from 'node:child_process';
import fs from 'node:fs';
const PORT = 9333;
const HOME = 'http://localhost:8123/404#rivals';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const KEYS = {
  Enter: ['Enter', 'Enter', 13, '\r'],
  ShiftLeft: ['Shift', 'ShiftLeft', 16],
  ShiftRight: ['Shift', 'ShiftRight', 16],
  ' ': [' ', 'Space', 32, ' '],
  ArrowUp: ['ArrowUp', 'ArrowUp', 38],
  ArrowDown: ['ArrowDown', 'ArrowDown', 40],
  ArrowLeft: ['ArrowLeft', 'ArrowLeft', 37],
  ArrowRight: ['ArrowRight', 'ArrowRight', 39],
};
const key = (k) =>
  KEYS[k] ??
  (/\d/.test(k) ? [k, 'Digit' + k, k.charCodeAt(), k] : [k, 'Key' + k.toUpperCase(), k.toUpperCase().charCodeAt(), k]);

export async function phone(serial, seek) {
  const adb = (...a) => spawnSync('adb', ['-s', serial, ...a], { encoding: 'utf8' }).stdout;
  adb('forward', `tcp:${PORT}`, 'localabstract:chrome_devtools_remote');
  for (const p of [8123, 8131, 8132]) adb('reverse', `tcp:${p}`, `tcp:${p}`);
  // A phone left alone turns its screen off, and then nothing is drawn.
  const awake = setInterval(() => spawn('adb', ['-s', serial, 'shell', 'input', 'keyevent', '224']), 15000);
  // A warm phone slows its processor down, by half and more. With COOL=46 everything starts with
  // the skin just below 46 degrees, so that all are slowed alike.
  const COOL = +(process.env.COOL ?? 0);
  const heat = () => {
    const t = adb('shell', 'dumpsys', 'thermalservice');
    return [+/Thermal Status: (\d)/.exec(t)?.[1], +/mValue=([\d.]+), mType=3/.exec(t)?.[1]];
  };
  for (let i = 0; COOL && i < 200; i++) {
    const [status, skin] = heat();
    if (status < 2 && skin < COOL) {
      console.log(`starts at ${skin} degrees, status ${status}`);
      break;
    }
    if (i % 6 === 0) console.log(`cooling: status ${status}, ${skin} degrees`);
    await sleep(10000);
  }
  const tab = (await (await fetch(`http://localhost:${PORT}/json/list`)).json()).find(
    (x) => x.type === 'page' && x.url === HOME,
  );
  if (!tab) throw new Error('open ' + HOME + ' on the phone first');
  const ws = new WebSocket(tab.webSocketDebuggerUrl.replace(/\/\/[^/]*/, `//localhost:${PORT}`));
  const asked = new Map();
  const ears = { console: [], pageerror: [] };
  const origins = new Map();
  let n = 0;
  let loaded = () => {};
  await new Promise((r, j) => {
    ws.onopen = r;
    ws.onerror = () => j(new Error('no connection to the tab'));
  });
  const send = (method, params = {}) =>
    new Promise((ok, no) => {
      asked.set(++n, { ok, no });
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) {
      const q = asked.get(m.id);
      asked.delete(m.id);
      return m.error ? q.no(new Error(m.error.message)) : q.ok(m.result);
    }
    if (m.method === 'Page.loadEventFired') loaded();
    if (m.method === 'Runtime.consoleAPICalled') {
      const text = m.params.args.map((a) => a.value ?? a.description ?? '').join(' ');
      for (const f of ears.console) f({ text: () => text });
    }
    if (m.method === 'Runtime.exceptionThrown')
      for (const f of ears.pageerror)
        f(new Error(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text));
    if (m.method === 'Page.javascriptDialogOpening') void send('Page.handleJavaScriptDialog', { accept: true });
  };
  for (const d of ['Page', 'Runtime', 'Network']) await send(d + '.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `(${seek})()` });
  const call = (f, a) => `(${f})(${a.map((x) => JSON.stringify(x) ?? 'undefined').join(',')})`;
  const p = {
    on: (e, f) => ears[e].push(f),
    waitForTimeout: sleep,
    async evaluate(f, ...a) {
      const r = await send('Runtime.evaluate', {
        expression: call(f, a),
        awaitPromise: true,
        returnByValue: true,
        userGesture: true,
      });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    },
    addInitScript: (f, ...a) => send('Page.addScriptToEvaluateOnNewDocument', { source: call(f, a) }),
    async goto(url, o = {}) {
      const done = new Promise((r) => {
        loaded = r;
      });
      const late = sleep(o.timeout ?? 60000).then(() => {
        throw new Error('the page did not load: ' + url);
      });
      const e = await send('Page.navigate', { url });
      if (e.errorText) throw new Error(e.errorText);
      await Promise.race([done, late]);
      late.catch(() => {});
      const { origin } = new URL(url);
      if (!origins.has(origin))
        origins.set(
          origin,
          await p.evaluate(async () => (await indexedDB.databases()).length + localStorage.length).catch(() => 1),
        );
    },
    async waitForFunction(f, a, o = {}) {
      for (const end = Date.now() + (o?.timeout ?? 30000); Date.now() < end; await sleep(100))
        if (await p.evaluate(f, a).catch(() => 0)) return;
      throw new Error('waited in vain');
    },
    // `:not(:empty)` and the like work; what is waited for counts when it is there, or, with `visible`, when it has a size.
    waitForSelector: (s, o = {}) =>
      p.waitForFunction(
        (x) => {
          const e = document.querySelector(x[0]);
          return e && (!x[1] || e.getClientRects().length > 0);
        },
        [s, o.state === 'visible'],
        o,
      ),
    isVisible: (s) => p.evaluate((x) => !!document.querySelector(x)?.getClientRects().length, s),
    $: (s) => p.evaluate((x) => !!document.querySelector(x), s),
    $$eval: (s, f) => p.evaluate(new Function('s', `return (${f})([...document.querySelectorAll(s)])`), s),
    getAttribute: (s, a) => p.evaluate((x) => document.querySelector(x[0]).getAttribute(x[1]), [s, a]),
    click: (s) => p.evaluate((x) => document.querySelector(x).click(), s),
    selectOption: (s, v) =>
      p.evaluate(
        (x) => {
          const e = document.querySelector(x[0]);
          e.value = [...e.options].find((o) => o.text === x[1] || o.value === x[1]).value;
          e.dispatchEvent(new Event('change', { bubbles: true }));
        },
        [s, v],
      ),
    /** The file is made in the page: Chrome may not read other apps' files. */
    setInputFiles: (s, file) =>
      p.evaluate(
        (x) => {
          const b = Uint8Array.from(atob(x[2]), (c) => c.charCodeAt());
          const t = new DataTransfer();
          const e = document.querySelector(x[0]);
          t.items.add(new File([b], x[1], { type: 'application/java-archive' }));
          e.files = t.files;
          e.dispatchEvent(new Event('input', { bubbles: true }));
          e.dispatchEvent(new Event('change', { bubbles: true }));
        },
        [s, file.split('/').pop(), fs.readFileSync(file, 'base64')],
      ),
    async screenshot({ path }) {
      fs.writeFileSync(path, Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    },
    keyboard: Object.fromEntries(
      [
        ['down', 'keyDown'],
        ['up', 'keyUp'],
      ].map(([name, type]) => [
        name,
        (k) => {
          const [a, code, c, text] = key(k);
          return send('Input.dispatchKeyEvent', {
            type,
            key: a,
            code,
            windowsVirtualKeyCode: c,
            ...(type === 'keyDown' && text && { text }),
          });
        },
      ]),
    ),
  };
  /** Processor seconds and memory (PSS) of Chrome's own and GPU processes and of the busiest tab, which is this one while a game runs. */
  let before = new Map();
  const cost = async () => {
    const all = adb(
      'shell',
      'for p in $(pgrep -f com.android.chrome); do echo "$(cat /proc/$p/stat) | $(tr "\\0" " " < /proc/$p/cmdline)"; done',
    )
      .split('\n')
      .filter(Boolean)
      .map((l) => {
        const f = l.slice(l.lastIndexOf(')', l.indexOf(' | ')) + 2).split(' ');
        return { pid: l.split(' ')[0], cpu: (+f[11] + +f[12]) / 100, tab: /sandboxed/.test(l.split(' | ')[1]) };
      });
    const spent = (x) => x.cpu - (before.get(x.pid) ?? 0);
    const tab = all.filter((x) => x.tab).sort((a, b) => spent(b) - spent(a))[0];
    const mine = [...all.filter((x) => !x.tab), tab];
    before = new Map(all.map((x) => [x.pid, x.cpu]));
    const held = (x) => +(/TOTAL PSS:\s+(\d+)/.exec(adb('shell', 'dumpsys', 'meminfo', x.pid))?.[1] ?? 0) / 1024;
    return {
      cpu: mine.reduce((s, x) => s + x.cpu, 0),
      memory: (types) => Math.round((types?.length === 1 ? [tab] : mine).reduce((s, x) => s + held(x), 0)),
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
  return { page: p, cost, close, send };
}
