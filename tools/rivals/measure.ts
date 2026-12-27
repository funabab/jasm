// What a visitor goes through with each web emulator: bytes downloaded, time until the first
// picture of a game, and, while it plays, processor time, memory and how evenly pictures come.
// usage: node tools/rivals/measure.ts GAME.jar OUT.json [--only a,b] [--secs 20] [--size 240x320] [--runs 3]
import fs from 'node:fs';
import path from 'node:path';
import { isRecord } from '../../web/src/shared/guards.ts';
import { textOf } from '../../web/src/shared/errors.ts';
import { Args, must } from '../lib/args.ts';
import { launch } from './chrome.ts';
import { proxy } from './proxy.ts';
import { emulators } from './emulators.ts';

const args = new Args();
const only = (args.value('--only') ?? '').split(',').filter(Boolean);
const secs = args.number('--secs', 20);
const size = args.value('--size') ?? '240x320';
const count = args.number('--runs', 3);
const jar = path.resolve(must(args.rest[0], 'GAME.jar'));
const out = path.resolve(must(args.rest[1], 'OUT.json'));
const had: unknown = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')) : {};
const all = isRecord(had) ? had : {};
/** What a run came to, a number for each thing measured; null for one this emulator does not let itself be asked. */
type Run = Record<string, number | null>;
const middle = (a: (number | null)[]) => [...a].sort((x, y) => (x ?? 0) - (y ?? 0))[a.length >> 1];
declare global {
  /** What `watch` saw: when the game's first picture came, by the clock, and when each did, by the page's own. */
  var watched: { first: number; times: number[] };
}

/** In the page: looks at the game's canvas at every picture the display shows. */
export const watch = (view: string): void => {
  if (window.watched) return;
  window.keepPictures();
  const c = new OffscreenCanvas(48, 64);
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) throw new Error('no canvas to look with');
  const w: typeof watched = (window.watched = { first: 0, times: [] });
  let was: number | undefined;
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
  const runs: Run[] = [];
  for (let n = 0; n < count; n++) {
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
      const t0 = await e.open(p, jar, { size });
      let first = 0;
      for (let i = 0; i < 1200 && !(first ||= up); i++) {
        await p.waitForTimeout(100);
        first = await p.evaluate(() => window.watched?.first ?? 0).catch(() => 0);
      }
      if (!first) throw new Error('no picture in two minutes');
      const early = { ready, start: first - t0, bytes: line.seen.bytes };
      await p.waitForTimeout(5000);
      const a = await cost();
      const from = await p.evaluate(() => performance.now());
      const t = Date.now();
      await p.waitForTimeout(secs * 1000);
      const b = await cost();
      const times = (await p.evaluate(() => window.watched.times)).filter((x) => x >= from);
      const gaps = times.slice(1).map((x, i) => x - (times[i] ?? NaN));
      const r = {
        ...early,
        load: (b.cpu - a.cpu) / ((Date.now() - t) / 1000),
        memory: b.memory(),
        page: b.memory(['renderer']),
        fps: up ? null : times.length / secs,
        longest: up ? null : Math.max(0, ...gaps),
        total: line.seen.bytes,
      };
      runs.push(r);
      console.log(id.padEnd(9), JSON.stringify(r));
      await p.screenshot({ path: `${out.replace(/\.json$/, '')}-${id}.png` });
    } catch (x) {
      console.log(id, 'failed', textOf(x).slice(0, 200));
      await p.screenshot({ path: `${out.replace(/\.json$/, '')}-${id}.png` }).catch(() => {});
    }
    await close();
    line.close();
  }
  const [one] = runs;
  if (one) {
    all[id] = {
      runs,
      middle: Object.fromEntries(Object.keys(one).map((k) => [k, middle(runs.map((r) => r[k] ?? null))])),
      when: new Date().toISOString(),
    };
    fs.writeFileSync(out, JSON.stringify(all, null, 1));
  }
}
