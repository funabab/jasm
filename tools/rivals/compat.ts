// Plays the same games in each web emulator with the same keys and keeps pictures of what comes.
// usage: node tools/rivals/compat.ts GAMES.txt OUTDIR --only ID [--part 0/4] [--secs 25] [--keys none]
//
// GAMES.txt has a line `WIDTHxHEIGHT PATH` for each game. OUTDIR/ID.jsonl gets a line per game: how
// long its first picture took, how many different pictures it showed, the most colors in one of
// them, and what the page complained of; OUTDIR/ID/NAME-1.png to -3.png are its screen after a
// third, two thirds and all of the time, or the whole page where the game's canvas is gone.
// `--keys none` leaves the game alone, for a second try of one that keys may have ended.
// `sheet.py` puts the pictures side by side to be judged by eye.
import fs from 'node:fs';
import path from 'node:path';
import { isText, recordOf } from '../../web/src/shared/guards.ts';
import { textOf } from '../../web/src/shared/errors.ts';
import { Args, must } from '../lib/args.ts';
import { chrome } from './chrome.ts';
import { emulators } from './emulators.ts';
import type { Press } from './emulators.ts';
if (process.env.PHONE) throw new Error('compat.ts needs a Chrome on this computer, not on a phone');
const args = new Args();
const id = must(args.value('--only'), '--only ID');
const [k = 0, n = 1] = (args.value('--part') ?? '0/1').split('/').map(Number);
const secs = args.number('--secs', 25);
const keys = args.value('--keys');
const list = path.resolve(must(args.rest[0], 'GAMES.txt'));
const out = path.resolve(must(args.rest[1], 'OUTDIR'));
const e = must(emulators[id], `an emulator called ${id}`);
/** What is written down of a game, a line of ID.jsonl. */
interface Result {
  game: string;
  size: string;
  first?: number;
  kinds?: number;
  colors?: number;
  failed?: string;
  said?: string[];
}
const isResult = recordOf<{ game: string }>({ game: isText }, {});
const file = `${out}/${id}.jsonl`;
fs.mkdirSync(`${out}/${id}`, { recursive: true });
const done = new Set(
  fs.existsSync(file)
    ? fs
        .readFileSync(file, 'utf8')
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((l) => {
          const was: unknown = JSON.parse(l);
          if (!isResult(was)) throw new Error(`${file} has a line without a game: ${l}`);
          return was.game;
        })
    : [],
);
const KEYS: Press[] = ['fire', 'left', 'five', 'fire', 'down', 'left', 'fire', 'east', 'fire', 'up', 'five', 'west'];

declare global {
  /** What `watch` saw. */
  var seen: { kinds: number; colors: number; first: number };
}
/** In the page: how many different pictures the game's canvas has shown, and the most colors in one. */
const watch = (view: string) => {
  if (window.seen) return;
  window.keepPictures();
  const c = new OffscreenCanvas(60, 80);
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) throw new Error('no canvas to look with');
  const w = (window.seen = { kinds: 0, colors: 0, first: 0 });
  const all = new Set<number>();
  g.imageSmoothingEnabled = false;
  const look = () => {
    requestAnimationFrame(look);
    const v = window.gameCanvas(view);
    if (!v?.width) return;
    try {
      g.drawImage(v, 0, 0, 60, 80);
    } catch {
      return;
    }
    const px = new Uint32Array(g.getImageData(0, 0, 60, 80).data.buffer);
    let h = 0;
    for (const x of px) h = Math.imul(h ^ x, 0x01000193) + (h >>> 15);
    if (all.has(h) || all.size > 999) return;
    all.add(h);
    const colors = new Set(px).size;
    if (!w.first && colors > 3) w.first = Date.now();
    w.kinds = all.size;
    w.colors = Math.max(w.colors, colors);
  };
  look();
};
const games = fs
  .readFileSync(list, 'utf8')
  .trim()
  .split('\n')
  .filter((_, i) => i % n === k);
for (const line of games) {
  const size = line.slice(0, line.indexOf(' '));
  const jar = line.slice(size.length + 1);
  const game = path.basename(jar, '.jar');
  if (done.has(game)) continue;
  const { page: p, close } = await chrome();
  const said: string[] = [];
  const r: Result = { game, size };
  p.on('console', (m) => {
    if (said.length < 200 && /error|exception|fault|not found|unsupported|unimplemented|panic/i.test(m.text()))
      said.push(m.text().slice(0, 200));
  });
  // A page that hangs answers nothing any more: its browser is closed, and the game counts as failed.
  const over = setTimeout(() => void close().catch(() => {}), 180000 + secs * 1000);
  let up = false;
  p.on('console', (m) => {
    if (e.up?.test(m.text())) up = true;
  });
  p.on('pageerror', (x) => said.push(x.message.slice(0, 200)));
  p.on('dialog', (d) => {
    said.push(d.message().slice(0, 200));
    d.dismiss().catch(() => {});
  });
  try {
    await p.addInitScript(watch, e.view);
    await p.goto(e.page, { timeout: 90000 });
    await e.ready?.(p);
    const t0 = await e.open(p, jar, { size });
    for (const late = Date.now() + 75000; Date.now() < late && !r.first && !up;) {
      await p.waitForTimeout(100);
      const f = await p.evaluate(() => window.seen?.first ?? 0).catch(() => 0);
      if (f) r.first = f - t0;
    }
    if (up) await p.waitForTimeout(4000);
    await e.focus?.(p);
    const end = Date.now() + secs * 1000;
    let shot = 0;
    const picture = async () => {
      shot++;
      const path = `${out}/${id}/${game}-${shot}.png`;
      if (e.whole) {
        const d = await p.evaluate((s) => window.gameCanvas(s)?.toDataURL(), e.view).catch(() => '');
        if (d) {
          fs.writeFileSync(path, Buffer.from(d.split(',')[1] ?? '', 'base64'));
          return;
        }
      }
      const v = await p.evaluateHandle((s) => window.gameCanvas(s), e.view);
      await (v.asElement() ?? p).screenshot({ path, timeout: 5000 }).catch(() => p.screenshot({ path, timeout: 5000 }));
    };
    for (let i = 0; Date.now() < end; i++) {
      await p.waitForTimeout(900);
      if (keys !== 'none') {
        const key = e.keys[must(KEYS[i % KEYS.length], 'a key')];
        await p.keyboard.down(key);
        await p.waitForTimeout(100);
        await p.keyboard.up(key);
      }
      if (Date.now() > end - secs * 1000 * (1 - (shot + 1) / 3)) await picture().catch(() => {});
    }
    while (shot < 3) await picture().catch(() => {});
    Object.assign(
      r,
      await p.evaluate(() => ({ kinds: window.seen?.kinds, colors: window.seen?.colors })).catch(() => ({})),
    );
  } catch (x) {
    r.failed = textOf(x).slice(0, 200);
    await p.screenshot({ path: `${out}/${id}/${game}-3.png` }).catch(() => {});
  }
  clearTimeout(over);
  r.said = [...new Set(said)].slice(0, 6);
  fs.appendFileSync(file, JSON.stringify(r) + '\n');
  console.log(id, JSON.stringify(r).slice(0, 200));
  await close().catch(() => {});
}
