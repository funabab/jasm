// What a visitor goes through with each web emulator: bytes downloaded, time until the first
// picture of a game, and, while it plays, processor time, memory and how evenly pictures come.
// usage: node tools/rivals/measure.mjs GAME.jar OUT.json [--only a,b] [--secs 20] [--size 240x320] [--runs 3]
import fs from 'node:fs';
import path from 'node:path';
import { launch } from './chrome.mjs';
import { proxy } from './proxy.mjs';
import { emulators } from './emulators.mjs';

const opt = { only: '', secs: '20', size: '240x320', runs: '3' };
const rest = [];
for (let a = process.argv.slice(2), i = 0; i < a.length; i++)
  if (a[i].startsWith('--')) opt[a[i].slice(2)] = a[++i];
  else rest.push(path.resolve(a[i]));
const only = opt.only.split(',').filter(Boolean);
const [jar, out] = rest;
const all = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out)) : {};
const middle = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];

/** In the page: looks at the game's canvas at every picture the display shows. */
export const watch = (view) => {
  if (window.watched) return;
  window.keepPictures();
  const c = new OffscreenCanvas(48, 64);
  const g = c.getContext('2d', { willReadFrequently: true });
  const w = (window.watched = { first: 0, times: [] });
  let was = '';
  const look = () => {
    requestAnimationFrame(look);
    const v = window.gameCanvas(view);
    if (!v?.width) return;
    try {
      g.drawImage(v, 0, 0, 48, 64);
    } catch {
      return;
    }
    const px = new Uint32Array(g.getImageData(0, 0, 48, 64).data.buffer);
    let h = 0;
    for (const x of px) h = Math.imul(h ^ x, 0x01000193) + (h >>> 15);
    if (h === was) return;
    was = h;
    if (!w.first && new Set(px).size > 12) w.first = Date.now();
    w.times.push(performance.now());
  };
  look();
};

for (const [id, e] of Object.entries(emulators)) {
  if (only.length && !only.includes(id)) continue;
  const runs = [];
  for (let n = 0; n < +opt.runs; n++) {
    const line = await proxy();
    const { page: p, cost, close } = await launch(line.url);
    try {
      let up = 0;
      p.on('console', (m) => {
        if (!up && e.up?.test(m.text())) up = Date.now();
      });
      const began = Date.now();
      await p.goto(e.page, { timeout: 90000 });
      await e.ready?.(p);
      const ready = Date.now() - began;
      // Pages opened later are watched from their start.
      await p.addInitScript(watch, e.view);
      await p.evaluate(watch, e.view);
      const t0 = await e.open(p, jar, { size: opt.size });
      let first = 0;
      for (let i = 0; i < 1200 && !(first ||= up); i++) {
        await p.waitForTimeout(100);
        first = await p.evaluate(() => window.watched?.first ?? 0).catch(() => 0);
      }
      if (!first) throw new Error('no picture in two minutes');
      const r = { ready, start: first - t0, bytes: line.seen.bytes };
      await p.waitForTimeout(5000);
      const a = await cost();
      const from = await p.evaluate(() => performance.now());
      const t = Date.now();
      await p.waitForTimeout(opt.secs * 1000);
      const b = await cost();
      const times = (await p.evaluate(() => window.watched.times)).filter((x) => x >= from);
      const gaps = times.slice(1).map((x, i) => x - times[i]);
      Object.assign(r, {
        load: (b.cpu - a.cpu) / ((Date.now() - t) / 1000),
        memory: b.memory(),
        page: b.memory(['renderer']),
        fps: up ? null : times.length / opt.secs,
        longest: up ? null : Math.max(0, ...gaps),
        total: line.seen.bytes,
      });
      runs.push(r);
      console.log(id.padEnd(9), JSON.stringify(r));
      await p.screenshot({ path: `${out.replace(/\.json$/, '')}-${id}.png` });
    } catch (x) {
      console.log(id, 'failed', x.message.slice(0, 200));
      await p.screenshot({ path: `${out.replace(/\.json$/, '')}-${id}.png` }).catch(() => {});
    }
    await close();
    line.close();
  }
  if (runs.length) {
    all[id] = {
      runs,
      middle: Object.fromEntries(Object.keys(runs[0]).map((k) => [k, middle(runs.map((r) => r[k]))])),
      when: new Date().toISOString(),
    };
    fs.writeFileSync(out, JSON.stringify(all, null, 1));
  }
}
