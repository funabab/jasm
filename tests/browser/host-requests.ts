import path from 'node:path';
import { chromium } from 'playwright-core';
import { Args } from '../../tools/lib/args.ts';
import type { Player } from '../../web/src/emulator/player/player.ts';
import { eventually } from '../lib/eventually.ts';
import { openSourceSite } from '../lib/source-site.ts';

const USAGE = `usage: python3 tests/emulator/class_library.py --probe .blood/probe.jar
       node tests/browser/host-requests.ts .blood/probe.jar
Runs tests/games/Probe.java in the web player, in Chrome, where the files of a game are the browser's (OPFS) and its
camera is Chrome's test pattern, never a real one. Prints the ok and FAIL lines of the game, and then checks from
outside: that the viewfinder is where the game put it, that a page out of sight stops the game, and that it runs on
when it was told to keep going in the background.`;

declare global {
  var player: Player;
  var logOfGame: string;
  var faultOfGame: string;
  var picturesPerSecond: number[];
  var gameClockMs: number;
  var setPageHidden: (isHidden: boolean) => void;
}

const GAME_PATIENCE_MS = 30_000;
const PATIENCE_MS = 10_000;
const MEASURED_MS = 1600;
const BACKGROUND_OF_THE_GAME = '203040';
const VIEWFINDER = { left: 20, top: 30, right: 140, bottom: 120 };
const BESIDE_THE_VIEWFINDER = [
  [10, 10],
  [150, 60],
  [60, 130],
] as const;

const [jar = ''] = new Args(USAGE).expectRest(1, 1);
const chrome = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
  ],
});
const page = await chrome.newPage();
const pageErrors: string[] = [];
page.on('pageerror', (error) => pageErrors.push(error.stack ?? error.message));
async function startGame(): Promise<void> {
  await openSourceSite(page, { '/game.jar': path.resolve(jar) });
  await page.evaluate(async () => {
    const { Player } = await import('/raw/src/emulator/player/player.ts');
    const place = document.body.appendChild(document.createElement('div'));
    place.style.cssText = 'width: 240px; height: 320px';
    const jar = await (await fetch('/game.jar')).arrayBuffer();
    globalThis.logOfGame = globalThis.faultOfGame = '';
    globalThis.picturesPerSecond = [];
    globalThis.gameClockMs = 0;
    globalThis.player = new Player(place, {
      jar,
      width: 240,
      height: 320,
      silent: true,
      filesFolder: 'probe',
      systemProperties: { 'probe.files': 'yes', 'probe.camera': 'yes' },
    });
    player.on('state', ({ fault }) => {
      if (fault) globalThis.faultOfGame = fault;
    });
    player.on('stats', ({ fps, clock }) => {
      picturesPerSecond.push(fps);
      globalThis.gameClockMs = clock;
    });
    setInterval(() => {
      void player.request('log').then((lines) => {
        globalThis.logOfGame += lines ?? '';
      });
    }, 200);
    globalThis.setPageHidden = (isHidden) => {
      Object.defineProperty(document, 'hidden', { get: () => isHidden, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    };
  });
}

const lookAtScreen = () =>
  page.evaluate(
    async ({ inside, beside }) => {
      const screenshot = await player.request('screenshot');
      if (!screenshot) return { coloursInside: 0, beside: [] };
      const { pixels, width } = screenshot;
      const colourAt = (x: number, y: number) => {
        const [blue = 0, green = 0, red = 0] = pixels.slice((y * width + x) * 4);
        return ((red << 16) | (green << 8) | blue).toString(16);
      };
      const colours = new Set<string>();
      for (let y = inside.top; y < inside.bottom; y += 3)
        for (let x = inside.left; x < inside.right; x += 3) colours.add(colourAt(x, y));
      return { coloursInside: colours.size, beside: beside.map(([x, y]) => colourAt(x, y)) };
    },
    { inside: VIEWFINDER, beside: BESIDE_THE_VIEWFINDER },
  );

async function mostPicturesPerSecond(): Promise<number> {
  await page.evaluate(() => {
    globalThis.picturesPerSecond = [];
  });
  await page.waitForTimeout(MEASURED_MS);
  return page.evaluate(() => Math.max(0, ...picturesPerSecond));
}

async function gameTimePassed(): Promise<number> {
  const before = await page.evaluate(() => gameClockMs);
  await page.waitForTimeout(MEASURED_MS);
  return (await page.evaluate(() => gameClockMs)) - before;
}

const setPageHidden = (isHidden: boolean) => page.evaluate((isHidden) => globalThis.setPageHidden(isHidden), isHidden);
const setRunsInBackground = (runsInBackground: boolean) =>
  page.evaluate((runsInBackground) => player.configure({ runsInBackground }), runsInBackground);

const results: string[] = [];
const check = (name: string, holds: boolean, found: unknown) =>
  results.push(holds ? `ok ${name}` : `FAIL ${name} ${JSON.stringify(found)}`);

async function checkFromOutside(): Promise<void> {
  let look = await lookAtScreen();
  const showsCamera = await eventually(async () => {
    look = await lookAtScreen();
    return look.coloursInside >= 4 && look.beside.every((colour) => colour === BACKGROUND_OF_THE_GAME);
  }, PATIENCE_MS);
  check('screen.viewfinder', showsCamera, look);

  const inSight = await mostPicturesPerSecond();
  await setPageHidden(true);
  await page.waitForTimeout(500);
  const outOfSight = await mostPicturesPerSecond();
  await setRunsInBackground(true);
  await page.waitForTimeout(500);
  const inBackgroundMs = await gameTimePassed();
  await setRunsInBackground(false);
  await page.waitForTimeout(500);
  const stoppedMs = await gameTimePassed();
  await setPageHidden(false);
  await page.waitForTimeout(500);
  const backInSight = await mostPicturesPerSecond();
  check('sight.hidden', inSight > 1 && outOfSight === 0 && backInSight > 1, { inSight, outOfSight, backInSight });
  check('sight.background', inBackgroundMs > 1000 && stoppedMs === 0, { inBackgroundMs, stoppedMs });
}

await startGame();
const isDone = await eventually(() => page.evaluate(() => /^done$/m.test(logOfGame)), GAME_PATIENCE_MS);
const log = await page.evaluate(() => logOfGame);
if (isDone) await checkFromOutside();
else results.push('FAIL the game did not finish');
const fault = await page.evaluate(() => faultOfGame);
if (fault) results.push(`FAIL ${fault}`);
results.push(...pageErrors.map((error) => `FAIL ${error}`));
await chrome.close();

const lines = [...log.split('\n').filter((line) => /^(ok|FAIL)\b/.test(line) || /uncaught/i.test(line)), ...results];
const failures = lines.filter((line) => !line.startsWith('ok '));
console.log(lines.join('\n'));
console.log(`${lines.length - failures.length} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
