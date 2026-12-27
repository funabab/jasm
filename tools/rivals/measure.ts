import path from 'node:path';
import { errorMessage } from '../../web/src/shared/errors.ts';
import { Args } from '../lib/args.ts';
import { launch } from './chrome.ts';
import type { Emulator } from './emulators.ts';
import { startSlowProxy } from './proxy.ts';
import { ResultFile, chooseEmulators } from './results.ts';

type Measurement = Record<string, number | null>;
declare global {
  var watchedPictures: { firstAt: number; times: number[] } | undefined;
}

const USAGE = `usage: node tools/rivals/measure.ts GAME.jar OUT.json [--only ID,ID] [--secs 20] [--size 240x320] [--runs 3]
Measures what a visitor goes through with each web emulator: bytes downloaded, time to the first picture,
and, while the game plays, processor time, memory and how evenly pictures come.`;

const args = new Args(USAGE);
const only = args.value('--only');
const seconds = args.number('--secs', 20);
const size = args.value('--size') ?? '240x320';
const runs = args.number('--runs', 3);
const [jarFile = '', resultFile = ''] = args.expectRest(2);
const jar = path.resolve(jarFile);
const results = new ResultFile(resultFile);

const watchPictures = (canvasSelector: string): void => {
  if (window.watchedPictures) return;
  window.keepWebglPictures();
  const context = new OffscreenCanvas(48, 64).getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('no canvas to look with');
  const watched = (window.watchedPictures = { firstAt: 0, times: new Array<number>() });
  let lastHash: number | undefined;
  const look = () => {
    requestAnimationFrame(look);
    const canvas = window.gameCanvas(canvasSelector);
    if (!canvas?.width) return;
    try {
      context.drawImage(canvas, 0, 0, 48, 64);
    } catch {
      return;
    }
    const pixels = new Uint32Array(context.getImageData(0, 0, 48, 64).data.buffer);
    let hash = 0;
    for (const pixel of pixels) hash = Math.imul(hash ^ pixel, 0x01000193) + (hash >>> 15);
    if (hash === lastHash) return;
    lastHash = hash;
    if (!watched.firstAt && new Set(pixels).size > 12) watched.firstAt = Date.now();
    watched.times.push(performance.now());
  };
  look();
};

async function measureVisit(id: string, emulator: Emulator): Promise<Measurement | null> {
  const line = await startSlowProxy();
  const { page, cost, close } = await launch(line.url);
  try {
    let loggedStartAt = 0;
    page.on('console', (message) => {
      if (!loggedStartAt && emulator.logWhenStarted?.test(message.text())) loggedStartAt = Date.now();
    });
    const began = Date.now();
    await page.goto(emulator.url, { timeout: 90000 });
    await emulator.ready?.(page);
    const ready = Date.now() - began;
    await page.addInitScript(watchPictures, emulator.canvas);
    await page.evaluate(watchPictures, emulator.canvas);
    const startedAt = await emulator.open(page, jar, { size });
    let firstPictureAt = 0;
    for (let i = 0; i < 1200 && !(firstPictureAt ||= loggedStartAt); i++) {
      await page.waitForTimeout(100);
      firstPictureAt = await page.evaluate(() => window.watchedPictures?.firstAt ?? 0).catch(() => 0);
    }
    if (!firstPictureAt) throw new Error('no picture in two minutes');
    const start = firstPictureAt - startedAt;
    const bytes = line.received.bytes;
    await page.waitForTimeout(5000);

    const costBefore = await cost();
    const from = await page.evaluate(() => performance.now());
    const measuredFrom = Date.now();
    await page.waitForTimeout(seconds * 1000);
    const costAfter = await cost();
    const load = (costAfter.cpuSeconds - costBefore.cpuSeconds) / ((Date.now() - measuredFrom) / 1000);
    const allTimes = await page.evaluate(() => window.watchedPictures?.times ?? []);
    const times = allTimes.filter((time) => time >= from);
    const gaps = times.slice(1).map((time, i) => time - (times[i] ?? NaN));
    const measurement = {
      ready,
      start,
      bytes,
      load,
      memory: costAfter.memory(),
      page: costAfter.memory(['renderer']),
      fps: loggedStartAt ? null : times.length / seconds,
      longest: loggedStartAt ? null : Math.max(0, ...gaps),
      total: line.received.bytes,
    };
    console.log(id.padEnd(9), JSON.stringify(measurement));
    return measurement;
  } catch (e) {
    console.log(id, 'failed', errorMessage(e).slice(0, 200));
    return null;
  } finally {
    await page.screenshot({ path: results.screenshotOf(id) }).catch(() => {});
    await close();
    line.close();
  }
}

function middleOf(measurements: Measurement[]): Measurement {
  const names = Object.keys(measurements[0] ?? {});
  const middleValue = (name: string) =>
    measurements.map((measurement) => measurement[name] ?? null).sort((a, b) => (a ?? 0) - (b ?? 0))[
      measurements.length >> 1
    ] ?? null;
  return Object.fromEntries(names.map((name) => [name, middleValue(name)]));
}

for (const [id, emulator] of chooseEmulators(only)) {
  const measurements: Measurement[] = [];
  for (let run = 0; run < runs; run++) {
    const measurement = await measureVisit(id, emulator);
    if (measurement) measurements.push(measurement);
  }
  if (measurements.length) results.save(id, { runs: measurements, middle: middleOf(measurements) });
}
