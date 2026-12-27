import fs from 'node:fs';
import path from 'node:path';
import { errorMessage } from '../../web/src/shared/errors.ts';
import { isString, recordOf } from '../../web/src/shared/guards.ts';
import { Args, must } from '../lib/args.ts';
import { launchLocally } from './chrome.ts';
import { emulators } from './emulators.ts';
import type { PhoneKey } from './emulators.ts';

type LocalPage = Awaited<ReturnType<typeof launchLocally>>['page'];
interface Game {
  name: string;
  jar: string;
  size: string;
}
interface Result {
  game: string;
  size: string;
  first?: number;
  kinds?: number;
  colors?: number;
  failed?: string;
  said?: string[];
}
declare global {
  var seenPictures: { kinds: number; colors: number; firstAt: number } | undefined;
}

const USAGE = `usage: node tools/rivals/compat.ts GAMES.txt OUTDIR --only ID [--part 0/4] [--secs 25] [--keys none]
Plays the same games in a web emulator with the same keys. ID is one of ${Object.keys(emulators).join(', ')}.
GAMES.txt has a line "WIDTHxHEIGHT PATH" for
each game. OUTDIR/ID.jsonl gets a line per game: ms to the first picture, how many different pictures came,
the most colours in one, and what the page complained of. OUTDIR/ID/NAME-1.png to -3.png are the screen
after a third, two thirds and all of the time. Games already in OUTDIR/ID.jsonl are left out.
--keys none presses nothing, for a second try of a game that keys may have ended.
tools/rivals/sheet.py puts the pictures side by side.`;
const KEY_SEQUENCE: PhoneKey[] = [
  'fire',
  'leftSoft',
  'five',
  'fire',
  'down',
  'leftSoft',
  'fire',
  'right',
  'fire',
  'up',
  'five',
  'left',
];
const PICTURES_PER_GAME = 3;
const LONGEST_START_MS = 75_000;
const LONGEST_VISIT_MS = 180_000;
const COMPLAINT = /error|exception|fault|not found|unsupported|unimplemented|panic/i;

const args = new Args(USAGE);
const id = args.value('--only') ?? args.endWithUsage();
const emulator = emulators[id] ?? args.endWithUsage();
const [part = 0, parts = 1] = (args.value('--part') ?? '0/1').split('/').map(Number);
const seconds = args.number('--secs', 25);
const pressesKeys = args.value('--keys') !== 'none';
const [listFile = '', outFolder = ''] = args.expectRest(2);
if (process.env.PHONE) throw new Error('compat.ts needs a Chrome on this computer, not on a phone');
const resultFile = path.resolve(outFolder, `${id}.jsonl`);
const pictureFolder = path.resolve(outFolder, id);

const isResult = recordOf<{ game: string }>({ game: isString }, {});

function readFinishedGames(): Set<string> {
  if (!fs.existsSync(resultFile)) return new Set();
  const lines = fs.readFileSync(resultFile, 'utf8').split('\n').filter(Boolean);
  return new Set(
    lines.map((line) => {
      const result: unknown = JSON.parse(line);
      if (!isResult(result)) throw new Error(`${resultFile} has a line without a game: ${line}`);
      return result.game;
    }),
  );
}

function readGames(): Game[] {
  const lines = fs.readFileSync(listFile, 'utf8').trim().split('\n');
  return lines.map((line) => {
    const size = line.slice(0, line.indexOf(' '));
    const jar = line.slice(size.length + 1);
    return { size, jar, name: path.basename(jar, '.jar') };
  });
}

const watchPictures = (canvasSelector: string) => {
  if (window.seenPictures) return;
  window.keepWebglPictures();
  const context = new OffscreenCanvas(60, 80).getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('no canvas to look with');
  const seen = (window.seenPictures = { kinds: 0, colors: 0, firstAt: 0 });
  const hashes = new Set<number>();
  context.imageSmoothingEnabled = false;
  const look = () => {
    requestAnimationFrame(look);
    const canvas = window.gameCanvas(canvasSelector);
    if (!canvas?.width) return;
    try {
      context.drawImage(canvas, 0, 0, 60, 80);
    } catch {
      return;
    }
    const pixels = new Uint32Array(context.getImageData(0, 0, 60, 80).data.buffer);
    let hash = 0;
    for (const pixel of pixels) hash = Math.imul(hash ^ pixel, 0x01000193) + (hash >>> 15);
    if (hashes.has(hash) || hashes.size > 999) return;
    hashes.add(hash);
    const colors = new Set(pixels).size;
    if (!seen.firstAt && colors > 3) seen.firstAt = Date.now();
    seen.kinds = hashes.size;
    seen.colors = Math.max(seen.colors, colors);
  };
  look();
};

function collectComplaints(page: LocalPage): string[] {
  const complaints: string[] = [];
  page.on('console', (message) => {
    if (complaints.length < 200 && COMPLAINT.test(message.text())) complaints.push(message.text().slice(0, 200));
  });
  page.on('pageerror', (error) => complaints.push(error.message.slice(0, 200)));
  page.on('dialog', (dialog) => {
    complaints.push(dialog.message().slice(0, 200));
    dialog.dismiss().catch(() => {});
  });
  return complaints;
}

async function saveScreen(page: LocalPage, canvas: string, savesCanvas: boolean, file: string): Promise<void> {
  if (savesCanvas) {
    const address = await page.evaluate((selector) => window.gameCanvas(selector)?.toDataURL(), canvas).catch(() => '');
    if (address) {
      fs.writeFileSync(file, Buffer.from(address.split(',')[1] ?? '', 'base64'));
      return;
    }
  }
  const options = { path: file, timeout: 5000 };
  const found = await page.evaluateHandle((selector) => window.gameCanvas(selector), canvas);
  await (found.asElement() ?? page).screenshot(options).catch(() => page.screenshot(options));
}

async function pressKeysAndSaveScreens(page: LocalPage, saveNext: () => Promise<void>): Promise<void> {
  const start = Date.now();
  let saved = 0;
  const save = () => {
    saved++;
    return saveNext().catch(() => {});
  };
  for (let i = 0; Date.now() < start + seconds * 1000; i++) {
    await page.waitForTimeout(900);
    if (pressesKeys) {
      const key = emulator.keys[must(KEY_SEQUENCE[i % KEY_SEQUENCE.length], 'a key')];
      await page.keyboard.down(key);
      await page.waitForTimeout(100);
      await page.keyboard.up(key);
    }
    if (Date.now() > start + (seconds * 1000 * (saved + 1)) / PICTURES_PER_GAME) await save();
  }
  while (saved < PICTURES_PER_GAME) await save();
}

async function play({ name, jar, size }: Game): Promise<Result> {
  const { url, canvas, savesCanvasInsteadOfPage = false, logWhenStarted, ...actions } = emulator;
  const { page, close } = await launchLocally();
  const complaints = collectComplaints(page);
  const result: Result = { game: name, size };
  const closeWhenStuck = setTimeout(() => void close().catch(() => {}), LONGEST_VISIT_MS + seconds * 1000);
  let hasLoggedStart = false;
  page.on('console', (message) => {
    if (logWhenStarted?.test(message.text())) hasLoggedStart = true;
  });
  const fileOf = (number: number) => path.join(pictureFolder, `${name}-${number}.png`);
  try {
    await page.addInitScript(watchPictures, canvas);
    await page.goto(url, { timeout: 90000 });
    await actions.ready?.(page);
    const startedAt = await actions.open(page, jar, { size });
    for (const end = Date.now() + LONGEST_START_MS; Date.now() < end && !result.first && !hasLoggedStart;) {
      await page.waitForTimeout(100);
      const firstAt = await page.evaluate(() => window.seenPictures?.firstAt ?? 0).catch(() => 0);
      if (firstAt) result.first = firstAt - startedAt;
    }
    if (hasLoggedStart) await page.waitForTimeout(4000);
    await actions.focus?.(page);
    let number = 0;
    await pressKeysAndSaveScreens(page, () => saveScreen(page, canvas, savesCanvasInsteadOfPage, fileOf(++number)));
    const seen = await page.evaluate(() => window.seenPictures).catch(() => undefined);
    if (seen) Object.assign(result, { kinds: seen.kinds, colors: seen.colors });
  } catch (e) {
    result.failed = errorMessage(e).slice(0, 200);
    await page.screenshot({ path: fileOf(PICTURES_PER_GAME) }).catch(() => {});
  }
  clearTimeout(closeWhenStuck);
  result.said = [...new Set(complaints)].slice(0, 6);
  await close().catch(() => {});
  return result;
}

fs.mkdirSync(pictureFolder, { recursive: true });
const finished = readFinishedGames();
const chosen = readGames().filter((_, i) => i % parts === part);
for (const game of chosen) {
  if (finished.has(game.name)) continue;
  const result = await play(game);
  fs.appendFileSync(resultFile, JSON.stringify(result) + '\n');
  console.log(id, JSON.stringify(result).slice(0, 200));
}
