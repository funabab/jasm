import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import type { Page } from 'playwright-core';
import { chromium } from 'playwright-core';
import { sharePictureName } from '../../web/src/build/share-picture-name.ts';
import { isTurn } from '../../web/src/emulator/games/game.ts';
import { errorMessage } from '../../web/src/shared/errors.ts';
import { isString, recordOf } from '../../web/src/shared/guards.ts';
import { Args } from '../lib/args.ts';
import { inRoot } from '../lib/paths.ts';
import { contentTypeOf, readForBrowser } from '../lib/browser-files.ts';
import { readList, readShowcase } from './list.ts';
import type { ShownGame } from './share-picture-canvas.ts';

interface Job extends ShownGame {
  name: string;
}

const USAGE = `usage: node tools/library/share-pictures.ts list FOLDER
       node tools/library/share-pictures.ts draw FOLDER
list tells the games whose picture is not in FOLDER, each as a line of JSON.
draw reads lines {"name", "title", "maker", "screen", "picture"}, draws FOLDER/NAME.png and answers {"name"}.
Without "picture", the PNG of a moment of the game, it draws the cover that the library paints.`;
const BROWSERS = 2;
const ORIGIN = 'http://share-picture.test';
const isJob = recordOf<Job>(
  { name: isString, title: isString },
  { maker: isString, screen: isString, turn: isTurn, picture: isString },
);

function listMissing(folder: string): void {
  const present = new Set(fs.readdirSync(folder));
  const openings = new Map(readShowcase().map(({ sum, opening }) => [sum, opening]));
  for (const game of readList().games) {
    const name = sharePictureName(game);
    if (present.has(`${name}.png`)) continue;
    const { title, maker, screen, turn, sum, still, attrs, adult } = game;
    const moment = adult ? { still: '' } : { still, ...(sum && openings.get(sum)) };
    console.log(JSON.stringify({ name, title, maker, screen, turn, sum, attrs, ...moment }));
  }
}

async function openPage(pictureFor: (url: string) => string | undefined): Promise<Page> {
  const browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage();
  await page.route(`${ORIGIN}/**`, (route) => {
    const { pathname } = new URL(route.request().url());
    const file = pictureFor(pathname) ?? inRoot(pathname);
    try {
      return route.fulfill({ body: readForBrowser(file), contentType: contentTypeOf(file) });
    } catch {
      return route.fulfill({ status: 404, body: '' });
    }
  });
  await page.goto(`${ORIGIN}/tools/library/share-picture.html`);
  await page.waitForFunction(() => globalThis.drawSharePicture);
  return page;
}

async function drawInOneBrowser(lines: AsyncIterator<string, unknown>, folder: string): Promise<void> {
  const pictures = new Map<string, string>();
  const page = await openPage((url) => pictures.get(url));
  for (let count = 0; ; count++) {
    const { value, done } = await lines.next();
    if (done) break;
    const job: unknown = JSON.parse(String(value));
    if (!isJob(job)) throw new Error(`this is no picture to draw: ${String(value)}`);
    const { name, picture, ...game } = job;
    const url = `/picture${count}.png`;
    pictures.clear();
    if (picture) pictures.set(url, picture);
    try {
      const png = await page.evaluate((shown) => globalThis.drawSharePicture(shown), {
        ...game,
        ...(picture && { picture: url }),
      });
      fs.writeFileSync(path.join(folder, `${name}.png`), Buffer.from(png, 'base64'));
      console.log(JSON.stringify({ name }));
    } catch (e) {
      console.log(JSON.stringify({ name, bad: errorMessage(e).slice(0, 200) }));
    }
  }
  await page.context().browser()?.close();
}

const args = new Args(USAGE);
const [command, folder = ''] = args.expectRest(2);
if (command === 'list') listMissing(folder);
else if (command === 'draw') {
  const lines = readline.createInterface({ input: process.stdin })[Symbol.asyncIterator]();
  await Promise.all(Array.from({ length: BROWSERS }, () => drawInOneBrowser(lines, folder)));
} else args.endWithUsage();
