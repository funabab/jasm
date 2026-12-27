// Draws every picture of the brand into web/public: the icons for tabs and apps, and the pictures shown
// with a shared link. All come from the runner's own squares (web/src/shared/runner.ts), so they follow it.
// usage: node tools/website/draw-brand.ts [OUT]
// Needs playwright-core (npm install in the folder of the repository) and Chrome.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { squares, RED, PALE, NEAR, FAR } from '../../web/src/shared/runner.ts';
import type { Square } from '../../web/src/shared/runner.ts';
const top = path.join(import.meta.dirname, '../..');
const out = process.argv[2] ?? top + '/web/public';
const GROUND = '#171717';
const rects = (list: Square[], dx = 0, dy = 0) =>
  list.map(([x, y, w, h, c]) => `<rect x="${x + dx}" y="${y + dy}" width="${w}" height="${h}" fill="${c}"/>`).join('');

// In a tab the trail is one square shorter: 8 squares wide, so that each is 2 whole pixels at 16.
const tab = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" shape-rendering="crispEdges">${rects(
  [
    [-3, 4, 1.5, 2, FAR],
    [-1.5, 2, 1.5, 4, NEAR],
    [0, 0, 5, 6, RED],
    [1, 1, 1, 2, PALE],
    [3, 1, 1, 2, PALE],
  ],
  3,
  1,
)}</svg>\n`;
/** An app's icon, `box` squares wide. Android cuts the maskable one to its own shape and needs more room around it. */
const app = (box: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${box} ${box}" shape-rendering="crispEdges"><rect width="${box}" height="${box}" fill="${GROUND}"/>${rects(squares(), (box - 9) / 2 + 4, (box - 6) / 2)}</svg>`;

const font = fs.readFileSync(top + '/web/src/fonts/bricolagegrotesque.woff2').toString('base64');
/** 1200 x 630: the runner at full speed, its streaks running off the picture, the lowest the longest. */
function poster(words: string, size = 100, u = 38, x = 896, y = 330) {
  const lines: [row: number, near: number, long: number][] = [
    [2, 2, 5.5],
    [3, 1.5, 4],
    [4, 5, 16.5],
    [5, 6, 23.6],
  ];
  const streaks = lines.flatMap(([row, near, long]): Square[] => [
    [-near, row, near, 1, NEAR],
    [-long, row, long - near, 1, FAR],
  ]);
  const still: Square[] = [
    [0, 0, 5, 6, RED],
    [1.67, 1, 1, 2, PALE],
    [3.67, 1, 1, 2, PALE],
  ];
  const runner = [...streaks, ...still].map(([a, b, w, h, c]): Square => [a * u, b * u, w * u, h * u, c]);
  const dots = [1124, 1168].map((d): Square => [d - x, 3 * u - 7, 14, 14, '#707070']);
  return `<style>@font-face{font-family:B;src:url(data:font/woff2;base64,${font});font-weight:200 800}body{background:${GROUND};color:#e6e6e6;position:relative}.runner{position:absolute;inset:0;width:1200px;height:630px}.words{position:absolute;left:64px;top:56px}.name{display:flex;align-items:center;gap:16px;font:800 34px/1 B;letter-spacing:-.005em}.name svg{width:45px;height:30px}h1{font:800 ${size}px/.98 B;letter-spacing:-.032em;margin-top:52px}h1 span{color:#8e8e8e}</style>
<svg class="runner" viewBox="0 0 1200 630" shape-rendering="crispEdges">${rects([...runner, ...dots], x, y)}</svg>
<div class="words"><div class="name"><svg viewBox="0 0 9 6" shape-rendering="crispEdges">${rects(squares(), 4)}</svg>JASM</div><h1>${words}</h1></div>`;
}

const b = await chromium.launch({ channel: 'chrome' });
async function shoot(name: string, w: number, h: number, html: string, clear = false) {
  const p = await b.newPage({ viewport: { width: w, height: h } });
  await p.setContent(
    `<!doctype html><style>*{margin:0}body{width:${w}px;height:${h}px;overflow:hidden}body>svg{display:block;width:${w}px;height:${h}px}</style>${html}`,
  );
  await p.evaluate(() => document.fonts.ready);
  const png = await p.screenshot({ omitBackground: clear });
  await p.close();
  if (name) fs.writeFileSync(`${out}/${name}`, png);
  return png;
}
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(out + '/icon.svg', tab);
const SIZES = [16, 32, 48];
const small = await Promise.all(SIZES.map((n) => shoot('', n, n, tab, true)));
await Promise.all([
  shoot('apple-touch-icon.png', 180, 180, app(12)),
  shoot('icon-192.png', 192, 192, app(12)),
  shoot('icon-512.png', 512, 512, app(12.8)),
  shoot('icon-maskable-512.png', 512, 512, app(16)),
  shoot('og.png', 1200, 630, poster('Bloody fast<br>J2ME emulator')),
  shoot('og-play.png', 1200, 630, poster('Ready to play?<br><span>Right in your browser</span>', 88)),
]);
await b.close();
// favicon.ico, for what asks for no other: the three small ones in one file.
const head = Buffer.alloc(6 + 16 * small.length);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(small.length, 4);
let at = head.length;
small.forEach((png, i) => {
  const o = 6 + 16 * i;
  head[o] = head[o + 1] = SIZES[i] ?? 0;
  head.writeUInt16LE(1, o + 4);
  head.writeUInt16LE(32, o + 6);
  head.writeUInt32LE(png.length, o + 8);
  head.writeUInt32LE(at, o + 12);
  at += png.length;
});
fs.writeFileSync(out + '/favicon.ico', Buffer.concat([head, ...small]));
