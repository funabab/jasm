// How long a key takes to change the picture in each web emulator, and how evenly pictures come,
// with the MIDlet tests/games/Reply.java. While it shows its 30 pictures a second the processor time and the
// memory of the browser are taken as well, and the watching stops for that. usage: node tools/rivals/reply.ts REPLY.jar OUT.json [--only a,b] [--look pixels]
import fs from 'node:fs';
import path from 'node:path';
import { isRecord } from '../../web/src/shared/guards.ts';
import { textOf } from '../../web/src/shared/errors.ts';
import { Args, must } from '../lib/args.ts';
import { launch } from './chrome.ts';
import { emulators } from './emulators.ts';
import type { Place } from './tab.ts';
const args = new Args();
const only = (args.value('--only') ?? '').split(',').filter(Boolean);
const taste = args.value('--look') ?? '';
const jar = path.resolve(must(args.rest[0], 'REPLY.jar'));
const out = path.resolve(must(args.rest[1], 'OUT.json'));
const had: unknown = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')) : {};
const all = isRecord(had) ? had : {};
const at = (a: number[], q: number) =>
  +([...a].sort((x, y) => x - y)[Math.floor((a.length - 1) * q)]?.toFixed(1) ?? NaN);
declare global {
  /** When a key went down, the upper half flipped and the bar moved. While it is `off` nobody looks. */
  var noted: { keys: number[]; flips: number[]; moves: number[]; off?: boolean };
}

/** In the page: notes when a key goes down, when the upper half of the canvas flips, and when the bar moves. */
const watch = ([view, part]: Place) => {
  if (window.noted) return;
  window.keepPictures();
  const c = new OffscreenCanvas(48, 64);
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) throw new Error('no canvas to look with');
  const w: typeof noted = (window.noted = { keys: [], flips: [], moves: [] });
  addEventListener('keydown', () => w.keys.push(performance.now()), true);
  let lit: boolean | null = null;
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
      const [x, y, width, height] = part ?? [0, 0, v.width, v.height];
      g.drawImage(v, x, y, width, height, 0, 0, 48, 64);
    } catch {
      return;
    }
    const d = g.getImageData(0, 0, 48, 64).data;
    const now = performance.now();
    const l = (d[(12 * 48 + 24) * 4 + 1] ?? 0) > 128;
    if (lit !== l) {
      if (lit !== null) w.flips.push(now);
      lit = l;
    }
    let bar = 0;
    for (let x = 0; x < 48; x++) {
      const i = (42 * 48 + x) * 4;
      const c = Math.max(d[i] ?? 0, d[i + 2] ?? 0);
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
    await e.open(p, jar, { size: '240x320', look: taste });
    for (let i = 0; i < 1200 && (await p.evaluate(() => window.noted?.moves.length ?? 0).catch(() => 0)) < 60; i++)
      await p.waitForTimeout(100);
    await p.waitForTimeout(3000);
    await e.focus?.(p);
    const from = await p.evaluate(() => performance.now());
    await p.waitForTimeout(10000);
    const moves = await p.evaluate((t) => noted.moves.filter((x) => x > t && x < t + 10000), from);
    const gaps = moves.slice(1).map((x, i) => x - (moves[i] ?? NaN));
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
    const waits: number[] = [];
    for (let i = 0; i < 30; i++) {
      await p.evaluate(() => {
        noted.keys.length = noted.flips.length = 0;
      });
      await p.keyboard.down(e.keys.five);
      await p.waitForTimeout(60);
      await p.keyboard.up(e.keys.five);
      for (let k = 0; k < 20 && !(await p.evaluate(() => noted.flips.length)); k++) await p.waitForTimeout(25);
      const w = await p.evaluate(() => (noted.flips[0] ?? NaN) - (noted.keys[0] ?? NaN));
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
    console.log(id, 'failed', textOf(x).slice(0, 200));
  }
  await p.screenshot({ path: `${out.replace(/\.json$/, '')}-${id}.png` }).catch(() => {});
  await close();
}
