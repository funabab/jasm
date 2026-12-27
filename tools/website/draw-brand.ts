import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import {
  BODY_COLOUR,
  BODY_HEIGHT,
  BODY_WIDTH,
  EYE_COLOUR,
  FAR_TRAIL_COLOUR,
  NEAR_TRAIL_COLOUR,
  runnerSquares,
} from '../../web/src/shared/runner.ts';
import type { Square } from '../../web/src/shared/runner.ts';
import { Args } from '../lib/args.ts';
import { inRoot } from '../lib/paths.ts';

const USAGE = `usage: node tools/website/draw-brand.ts [OUT]
Draws the icons for tabs and apps, and the pictures for shared links of the two main pages, into web/public.
They follow the runner of web/src/shared/runner.ts. Needs Chrome.`;
const GROUND = '#171717';
const WORDS_COLOUR = '#e6e6e6';
const QUIET_COLOUR = '#8e8e8e';
const DOT_COLOUR = '#707070';
const TRAIL_WIDTH = 4;
const FAVICON_SIZES = [16, 32, 48];
const POSTER_WIDTH = 1200;
const POSTER_HEIGHT = 630;
const POSTER_SQUARE = 38;
const POSTER_BODY = { x: 896, y: 330 };
const POSTER_STREAKS = [
  { row: 2, near: 2, length: 5.5 },
  { row: 3, near: 1.5, length: 4 },
  { row: 4, near: 5, length: 16.5 },
  { row: 5, near: 6, length: 23.6 },
];
const DOTS_AHEAD = [1124, 1168];
const DOT_SIZE = 14;

const [out = inRoot('web/public')] = new Args(USAGE).expectRest(0, 1);
const font = fs.readFileSync(inRoot('web/src/fonts/bricolagegrotesque.woff2')).toString('base64');

const toRects = (squares: Square[], left = 0, top = 0): string =>
  squares
    .map(([x, y, w, h, fill]) => `<rect x="${x + left}" y="${y + top}" width="${w}" height="${h}" fill="${fill}"/>`)
    .join('');

const tabIcon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" shape-rendering="crispEdges">${toRects(
  [
    [-3, 4, 1.5, 2, FAR_TRAIL_COLOUR],
    [-1.5, 2, 1.5, 4, NEAR_TRAIL_COLOUR],
    [0, 0, 5, 6, BODY_COLOUR],
    [1, 1, 1, 2, EYE_COLOUR],
    [3, 1, 1, 2, EYE_COLOUR],
  ],
  3,
  1,
)}</svg>\n`;

function appIcon(squaresAcross: number): string {
  const left = (squaresAcross - TRAIL_WIDTH - BODY_WIDTH) / 2 + TRAIL_WIDTH;
  const top = (squaresAcross - BODY_HEIGHT) / 2;
  const ground = `<rect width="${squaresAcross}" height="${squaresAcross}" fill="${GROUND}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${squaresAcross} ${squaresAcross}" shape-rendering="crispEdges">${ground}${toRects(runnerSquares(), left, top)}</svg>`;
}

function runnerAtFullSpeed(): Square[] {
  const streaks = POSTER_STREAKS.flatMap(({ row, near, length }): Square[] => [
    [-near, row, near, 1, NEAR_TRAIL_COLOUR],
    [-length, row, length - near, 1, FAR_TRAIL_COLOUR],
  ]);
  const body: Square[] = [
    [0, 0, BODY_WIDTH, BODY_HEIGHT, BODY_COLOUR],
    [1.67, 1, 1, 2, EYE_COLOUR],
    [3.67, 1, 1, 2, EYE_COLOUR],
  ];
  return [...streaks, ...body].map(([x, y, w, h, colour]) => [
    x * POSTER_SQUARE,
    y * POSTER_SQUARE,
    w * POSTER_SQUARE,
    h * POSTER_SQUARE,
    colour,
  ]);
}

function poster(words: string, fontSize: number): string {
  const { x, y } = POSTER_BODY;
  const dotTop = (BODY_HEIGHT * POSTER_SQUARE - DOT_SIZE) / 2;
  const dots = DOTS_AHEAD.map((left): Square => [left - x, dotTop, DOT_SIZE, DOT_SIZE, DOT_COLOUR]);
  return `<style>
@font-face { font-family: B; src: url(data:font/woff2;base64,${font}); font-weight: 200 800 }
body { background: ${GROUND}; color: ${WORDS_COLOUR}; position: relative }
.runner { position: absolute; inset: 0; width: ${POSTER_WIDTH}px; height: ${POSTER_HEIGHT}px }
.words { position: absolute; left: 64px; top: 56px }
.name { display: flex; align-items: center; gap: 16px; font: 800 34px/1 B; letter-spacing: -.005em }
.name svg { width: 45px; height: 30px }
h1 { font: 800 ${fontSize}px/.98 B; letter-spacing: -.032em; margin-top: 52px }
h1 span { color: ${QUIET_COLOUR} }
</style>
<svg class="runner" viewBox="0 0 ${POSTER_WIDTH} ${POSTER_HEIGHT}" shape-rendering="crispEdges">${toRects([...runnerAtFullSpeed(), ...dots], x, y)}</svg>
<div class="words"><div class="name"><svg viewBox="0 0 9 6" shape-rendering="crispEdges">${toRects(runnerSquares(), TRAIL_WIDTH)}</svg>JASM</div><h1>${words}</h1></div>`;
}

const browser = await chromium.launch({ channel: 'chrome' });

async function draw(html: string, width: number, height: number, omitBackground = false): Promise<Buffer> {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.setContent(
    `<!doctype html><style>*{margin:0}body{width:${width}px;height:${height}px;overflow:hidden}body>svg{display:block;width:${width}px;height:${height}px}</style>${html}`,
  );
  await page.evaluate(() => document.fonts.ready);
  const png = await page.screenshot({ omitBackground });
  await page.close();
  return png;
}

async function save(name: string, picture: Promise<Buffer>): Promise<void> {
  fs.writeFileSync(path.join(out, name), await picture);
}

function joinAsFavicon(pictures: Buffer[]): Buffer {
  const header = Buffer.alloc(6 + 16 * pictures.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pictures.length, 4);
  let start = header.length;
  for (const [i, png] of pictures.entries()) {
    const entry = 6 + 16 * i;
    const size = FAVICON_SIZES[i] ?? 0;
    header.writeUInt8(size, entry);
    header.writeUInt8(size, entry + 1);
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(png.length, entry + 8);
    header.writeUInt32LE(start, entry + 12);
    start += png.length;
  }
  return Buffer.concat([header, ...pictures]);
}

fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'icon.svg'), tabIcon);
const favicon = Promise.all(FAVICON_SIZES.map((size) => draw(tabIcon, size, size, true))).then(joinAsFavicon);
await Promise.all([
  save('favicon.ico', favicon),
  save('apple-touch-icon.png', draw(appIcon(12), 180, 180)),
  save('icon-192.png', draw(appIcon(12), 192, 192)),
  save('icon-512.png', draw(appIcon(12.8), 512, 512)),
  save('icon-maskable-512.png', draw(appIcon(16), 512, 512)),
  save('og.png', draw(poster('Bloody fast<br>J2ME emulator', 100), POSTER_WIDTH, POSTER_HEIGHT)),
  save(
    'og-play.png',
    draw(poster('Ready to play?<br><span>Right in your browser</span>', 88), POSTER_WIDTH, POSTER_HEIGHT),
  ),
]);
await browser.close();
