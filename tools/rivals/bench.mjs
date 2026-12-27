// Runs the benchmark MIDlet (tests/Bench.java) in every web emulator, one after the other, each in
// a fresh Chrome. usage: node tools/rivals/bench.mjs BENCH.jar OUT.json [--only a,b] [--secs 240]
//
// Build the JAR with `python3 tools/selftest.py --bench BENCH.jar`. Needs playwright-core
// (npm install in the folder of the repository), Chrome, `node tools/serve.mjs 8123` and, for
// j2me-web, its own server. The machine has to be idle.
import fs from 'node:fs';
import path from 'node:path';
import { launch } from './chrome.mjs';
import { emulators } from './emulators.mjs';

const opt = { only: '', secs: '240' };
const rest = [];
for (let a = process.argv.slice(2), i = 0; i < a.length; i++)
  if (a[i].startsWith('--')) opt[a[i].slice(2)] = a[++i];
  else rest.push(path.resolve(a[i]));
const only = opt.only.split(',').filter(Boolean);
const [jar, out] = rest;
const all = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out)) : {};
for (const [id, e] of Object.entries(emulators)) {
  if (only.length && !only.includes(id)) continue;
  const { page: p, close } = await launch();
  const tests = {};
  const errors = [];
  let done = false;
  let last = 0;
  p.on('console', (m) => {
    for (const [, n, v, ok] of m.text().matchAll(/BENCH (\w+) ([\d.]+) (.*)/g)) {
      // Three measurements of a second each: an emulator whose clock runs slow would seem fast.
      const now = Date.now();
      const real = last ? (now - last) / 1000 : 0;
      last = now;
      tests[n] = { rate: +v, ok: ok.trim(), real };
      console.log(id.padEnd(9), n.padEnd(8), v, ok, real.toFixed(2) + ' s');
    }
    if (/BENCH done/.test(m.text())) done = true;
  });
  p.on('pageerror', (x) => errors.push(x.message.slice(0, 200)));
  try {
    await p.goto(e.page, { timeout: 60000 });
    await e.ready?.(p);
    await e.open(p, jar, { size: '240x320', log: true, swift: true });
    for (let i = 0; i < +opt.secs && !done; i++) await p.waitForTimeout(1000);
  } catch (x) {
    errors.push(x.message.slice(0, 300));
  }
  await p.screenshot({ path: out.replace(/\.json$/, '') + '-' + id + '.png' }).catch(() => {});
  if (!done) console.log(id, 'did not finish', errors.slice(0, 3));
  all[id] = { done, tests, errors: errors.slice(0, 5), when: new Date().toISOString() };
  fs.writeFileSync(out, JSON.stringify(all, null, 1));
  await close();
}
