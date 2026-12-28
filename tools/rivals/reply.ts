import path from 'node:path';
import { errorMessage } from '../../web/src/shared/errors.ts';
import { Args } from '../lib/args.ts';
import { launch } from './chrome.ts';
import type { Emulator } from './emulators.ts';
import { ResultFile, chooseEmulators } from './results.ts';
import type { GamePlace, LaunchedTab, Tab } from './tab.ts';

declare global {
  var watchedReplies: { keys: number[]; flips: number[]; moves: number[]; isPaused: boolean } | undefined;
}

const USAGE = `usage: node tools/rivals/reply.ts REPLY.jar OUT.json [--only ID,ID] [--look pixels]
Measures in each web emulator how long a key takes to change the picture, how evenly pictures come, and
processor time and memory while tests/games/Reply.java shows 30 pictures a second. Make the JAR with
python3 tests/emulator/class_library.py --reply REPLY.jar.
  --look ID   the upscaler that Jasm uses`;
const PRESSES = 90;
const PICTURE_MS = 1000 / 30;
const PICTURES_MS = 10_000;
const COST_MS = 12_000;

const args = new Args(USAGE);
const only = args.value('--only');
const look = args.value('--look') ?? '';
const [jarFile = '', resultFile = ''] = args.expectRest(2);
const jar = path.resolve(jarFile);
const results = new ResultFile(resultFile);

const watchReplies = ([canvasSelector, gameArea]: GamePlace) => {
  if (window.watchedReplies) return;
  window.keepWebglPictures();
  const width = 48;
  const height = 64;
  const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('no canvas to look with');
  const watched: NonNullable<typeof watchedReplies> = { keys: [], flips: [], moves: [], isPaused: false };
  window.watchedReplies = watched;
  addEventListener('keydown', () => watched.keys.push(performance.now()), true);
  const isUpperHalfLit = (pixels: Uint8ClampedArray) => (pixels[(12 * width + 24) * 4 + 1] ?? 0) > 128;
  const placeOfBar = (pixels: Uint8ClampedArray) => {
    let place = 0;
    for (let x = 0; x < width; x++) {
      const at = (42 * width + x) * 4;
      const brightness = Math.max(pixels[at] ?? 0, pixels[at + 2] ?? 0);
      if (brightness > 100) place += (brightness - 32) * (x + 1);
    }
    return place;
  };
  let wasLit: boolean | null = null;
  let lastBar = -1;
  const lookAtPicture = () => {
    if (watched.isPaused) {
      setTimeout(lookAtPicture, 200);
      return;
    }
    requestAnimationFrame(lookAtPicture);
    const canvas = window.gameCanvas(canvasSelector);
    if (!canvas?.width) return;
    try {
      const area = gameArea ?? [0, 0, canvas.width, canvas.height];
      context.drawImage(canvas, ...area, 0, 0, width, height);
    } catch {
      return;
    }
    const pixels = context.getImageData(0, 0, width, height).data;
    const now = performance.now();
    const isLit = isUpperHalfLit(pixels);
    if (wasLit !== null && isLit !== wasLit) watched.flips.push(now);
    wasLit = isLit;
    const bar = placeOfBar(pixels);
    if (bar !== lastBar) watched.moves.push(now);
    lastBar = bar;
  };
  lookAtPicture();
};

const pauseWatching = (page: Tab, isPaused: boolean): Promise<void> =>
  page.evaluate(
    (paused) => {
      if (window.watchedReplies) window.watchedReplies.isPaused = !!paused;
    },
    isPaused ? 1 : 0,
  );

function quantile(values: number[], part: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return Number((sorted[Math.floor((sorted.length - 1) * part)] ?? NaN).toFixed(1));
}

async function measurePictures(page: Tab) {
  const from = await page.evaluate(() => performance.now());
  await page.waitForTimeout(PICTURES_MS);
  const allMoves = await page.evaluate(() => window.watchedReplies?.moves ?? []);
  const moves = allMoves.filter((time) => time > from && time < from + PICTURES_MS);
  const gaps = moves.slice(1).map((time, i) => time - (moves[i] ?? NaN));
  return {
    pictures: moves.length / (PICTURES_MS / 1000),
    gap: quantile(gaps, 0.5),
    gap99: quantile(gaps, 0.99),
    longest: quantile(gaps, 1),
  };
}

async function measureCost({ page, cost }: LaunchedTab) {
  await pauseWatching(page, true);
  await cost();
  await page.waitForTimeout(1000);
  const before = await cost();
  const from = Date.now();
  await page.waitForTimeout(COST_MS);
  const after = await cost();
  const load = (after.cpuSeconds - before.cpuSeconds) / ((Date.now() - from) / 1000);
  const measured = { load: +load.toFixed(3), memory: after.memory(), page: after.memory(['renderer']) };
  await pauseWatching(page, false);
  await page.waitForTimeout(500);
  return measured;
}

async function measureKeys(page: Tab, key: string) {
  const waits: number[] = [];
  for (let press = 0; press < PRESSES; press++) {
    await page.evaluate(() => {
      if (window.watchedReplies) window.watchedReplies.keys.length = window.watchedReplies.flips.length = 0;
    });
    await page.keyboard.down(key);
    await page.waitForTimeout(60);
    await page.keyboard.up(key);
    for (let i = 0; i < 20 && !(await page.evaluate(() => window.watchedReplies?.flips.length)); i++)
      await page.waitForTimeout(25);
    const wait = await page.evaluate(
      () => (window.watchedReplies?.flips[0] ?? NaN) - (window.watchedReplies?.keys[0] ?? NaN),
    );
    if (wait > 0) waits.push(wait);
    await page.waitForTimeout(150 + Math.random() * 2 * PICTURE_MS);
  }
  return { key: quantile(waits, 0.5), key90: quantile(waits, 0.9), presses: waits.length };
}

async function measureReplies(id: string, emulator: Emulator): Promise<void> {
  const launched = await launch();
  const { page, close } = launched;
  try {
    await page.addInitScript(watchReplies, [emulator.canvas, emulator.gameArea]);
    await page.goto(emulator.url, { timeout: 90000 });
    await emulator.ready?.(page);
    await emulator.open(page, jar, { size: '240x320', look });
    const countMoves = () => page.evaluate(() => window.watchedReplies?.moves.length ?? 0).catch(() => 0);
    for (let i = 0; i < 1200 && (await countMoves()) < 60; i++) await page.waitForTimeout(100);
    await page.waitForTimeout(3000);
    await emulator.focus?.(page);
    const pictures = await measurePictures(page);
    const cost = await measureCost(launched);
    const keys = await measureKeys(page, emulator.keys.five);
    const measured = { ...pictures, ...keys, ...cost };
    console.log(id.padEnd(9), JSON.stringify(measured));
    results.save(id, measured);
  } catch (e) {
    console.log(id, 'failed', errorMessage(e).slice(0, 200));
  }
  await page.screenshot({ path: results.screenshotOf(id) }).catch(() => {});
  await close();
}

for (const [id, emulator] of chooseEmulators(only)) await measureReplies(id, emulator);
