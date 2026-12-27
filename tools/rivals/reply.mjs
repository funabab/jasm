// How long a key takes to change the picture in each web emulator, and how evenly pictures come,
// with the MIDlet tests/Reply.java. While it shows its 30 pictures a second the processor time and the
// memory of the browser are taken as well, and the watching stops for that. usage: node tools/rivals/reply.mjs REPLY.jar OUT.json [--only a,b] [--look pixels]
import fs from 'node:fs';
import path from 'node:path';
import { launch } from './chrome.mjs';
import { emulators } from './emulators.mjs';
const opt = { only: '', look: '' };
const rest = [];
for (let a = process.argv.slice(2), i = 0; i < a.length; i++)
  if (a[i].startsWith('--')) opt[a[i].slice(2)] = a[++i];
  else rest.push(path.resolve(a[i]));
const only = opt.only.split(',').filter(Boolean);
const [jar, out] = rest;
const all = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out)) : {};
const at = (a, q) => +[...a].sort((x, y) => x - y)[Math.floor((a.length - 1) * q)]?.toFixed(1);

/** In the page: notes when a key goes down, when the upper half of the canvas flips, and when the bar moves. */
const watch = ([view, part]) => {
  if (window.noted) return;
  window.keepPictures();
  const c = new OffscreenCanvas(48, 64);
  const g = c.getContext('2d', { willReadFrequently: true });
  const w = (window.noted = { keys: [], flips: [], moves: [] });
  addEventListener('keydown', () => w.keys.push(performance.now()), true);
  let lit = null;
  let was = -1;
  const look = () => {
    if (w.off) {
      setTimeout(look, 200);
      return;
    }
    requestAnimationFrame(look);
    const v = window.gameCanvas(view);
    if (!v?.width) return;
    try {
      g.drawImage(v, ...(part ?? [0, 0, v.width, v.height]), 0, 0, 48, 64);
    } catch {
      return;
    }
    const d = g.getImageData(0, 0, 48, 64).data;
    const now = performance.now();
    const l = d[(12 * 48 + 24) * 4 + 1] > 128;
    if (lit !== l) {
      if (lit !== null) w.flips.push(now);
      lit = l;
    }
    let bar = 0;
    for (let x = 0; x < 48; x++) {
      const i = (42 * 48 + x) * 4;
      const c = Math.max(d[i], d[i + 2]);
      if (c > 100) bar += (c - 32) * (x + 1);
    }
    if (bar !== was) {
      w.moves.push(now);
      was = bar;
    }
  };
  look();
};
for (const [id, e] of Object.entries(emulators)) {
  if (only.length && !only.includes(id)) continue;
  const { page: p, cost, close } = await launch();
  try {
    await p.addInitScript(watch, [e.view, e.part]);
    await p.goto(e.page, { timeout: 90000 });
    await e.ready?.(p);
    await e.open(p, jar, { size: '240x320', look: opt.look });
    for (let i = 0; i < 1200 && (await p.evaluate(() => window.noted?.moves.length ?? 0).catch(() => 0)) < 60; i++)
      await p.waitForTimeout(100);
    await p.waitForTimeout(3000);
    await e.focus?.(p);
    const from = await p.evaluate(() => performance.now());
    await p.waitForTimeout(10000);
    const moves = await p.evaluate((t) => noted.moves.filter((x) => x > t && x < t + 10000), from);
    const gaps = moves.slice(1).map((x, i) => x - moves[i]);
    await p.evaluate(() => {
      noted.off = true;
    });
    await cost();
    await p.waitForTimeout(1000);
    const a = await cost();
    const t = Date.now();
    await p.waitForTimeout(12000);
    const b = await cost();
    const load = +((b.cpu - a.cpu) / ((Date.now() - t) / 1000)).toFixed(3);
    const memory = b.memory();
    const own = b.memory(['renderer']);
    await p.evaluate(() => {
      noted.off = false;
    });
    await p.waitForTimeout(500);
    const waits = [];
    for (let i = 0; i < 30; i++) {
      const n = await p.evaluate(() => {
        noted.keys.length = noted.flips.length = 0;
      });
      await p.keyboard.down(e.keys.five);
      await p.waitForTimeout(60);
      await p.keyboard.up(e.keys.five);
      for (let k = 0; k < 20 && !(await p.evaluate(() => noted.flips.length)); k++) await p.waitForTimeout(25);
      const w = await p.evaluate(() => noted.flips[0] - noted.keys[0]);
      if (w > 0) waits.push(w);
      await p.waitForTimeout(150 + ((i * 7) % 40));
    }
    all[id] = {
      pictures: moves.length / 10,
      gap: at(gaps, 0.5),
      gap99: at(gaps, 0.99),
      longest: at(gaps, 1),
      key: at(waits, 0.5),
      key90: at(waits, 0.9),
      presses: waits.length,
      load,
      memory,
      page: own,
      when: new Date().toISOString(),
    };
    console.log(id.padEnd(9), JSON.stringify(all[id]));
    fs.writeFileSync(out, JSON.stringify(all, null, 1));
  } catch (x) {
    console.log(id, 'failed', x.message.slice(0, 200));
  }
  await p.screenshot({ path: `${out.replace(/\.json$/, '')}-${id}.png` }).catch(() => {});
  await close();
}
