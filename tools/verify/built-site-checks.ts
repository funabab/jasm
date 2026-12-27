import fs from 'node:fs';
import zlib from 'node:zlib';
import { isStringList } from '../../web/src/shared/guards.ts';
import { readJson, readList } from '../library/list.ts';
import { must } from '../lib/args.ts';
import { inRoot } from '../lib/paths.ts';
import { failIfAny } from './commands.ts';

const PARTS_OF_ALL_PAGES = [0, 0.2, 0.4, 0.6, 0.8];
const TRUSTED_ADDRESS =
  /^https:\/\/((\*|www|web)\.)?(archive\.org|github\.com|funabab\.github\.io|blood-lang\.org|www\.w3\.org|schema\.org)\b/;
const FETCHED_BY_TAG = /<(?:script|img|link|iframe|source|video|audio)\b[^>]*?(?:src|href)="(https?:[^"]+)"/g;
const IMPORT_OF_WORKER_ITSELF = /from\s*["']\.\/(audio-worklet|[\w-]+-worker)-/;

const inSite = (...parts: string[]) => inRoot('web/dist', ...parts);
const read = (file: string) => fs.readFileSync(inSite(file), 'utf8');
const sizeOf = (file: string) => fs.statSync(inSite(file)).size;
const packedSizeOf = (file: string) => zlib.gzipSync(fs.readFileSync(inSite(file)), { level: 9 }).length;
const sum = (numbers: readonly number[]) => numbers.reduce((total, number) => total + number, 0);

function filesKeptForOffline(): string[] {
  const serviceWorker = read('sw.js');
  const list: unknown = JSON.parse(/\[("[^\]]*")\]/.exec(serviceWorker)?.[0] ?? 'null');
  if (!isStringList(list) || /__VERSION__|__FILES__/.test(serviceWorker))
    throw new Error(
      'sw.js was not filled in: web/src/integrations/service-worker.ts did not find its marks in web/src/service-worker/service-worker.js',
    );
  const files = list.map((file) => (file === '' || file.endsWith('/') ? `${file}index.html` : file));
  failIfAny(
    files.filter((file) => !fs.existsSync(inSite(file))),
    'sw.js names files that are not there',
  );
  return files;
}

export function checkBudgets(): string {
  const kept = filesKeptForOffline();
  const emulator = must(
    fs.readdirSync(inSite('_astro')).find((file) => /^jasm\..*\.wasm$/.test(file)),
    'the emulator in the build',
  );
  const budgets: [what: string, bytes: number, limit: number][] = [
    ['emulator', sizeOf(`_astro/${emulator}`), 999_999],
    ['player without a connection', sum(kept.map(sizeOf)), 2_300_000],
    ['landing page, packed', packedSizeOf('index.html'), 20_000],
    ['page of the player, packed', packedSizeOf('play/index.html'), 19_000],
    ['scripts of the player, packed', sum(kept.filter((file) => file.endsWith('.js')).map(packedSizeOf)), 200_000],
  ];
  failIfAny(
    budgets
      .filter(([, bytes, limit]) => bytes > limit)
      .map(([what, bytes, limit]) => `${what}: ${bytes.toLocaleString('en')} bytes, not ${limit.toLocaleString('en')}`),
    'larger than agreed on (tools/verify/built-site-checks.ts)',
  );
  return budgets.map(([what, bytes]) => `${what} ${Math.round(bytes / 1000).toLocaleString('en')} KB`).join(', ');
}

function checkNumberOfPages(gamePages: readonly string[]): void {
  const hiddenList = inRoot('web/catalog/hidden.json');
  const hidden = fs.existsSync(hiddenList) ? readJson(hiddenList, isStringList) : [];
  const games = readList().games.length;
  if (!hidden.length && gamePages.length !== games) throw new Error(`${games} games, but ${gamePages.length} pages`);
}

export function checkPages(): void {
  const gamePages = fs.readdirSync(inSite('play')).filter((name) => name !== 'index.html');
  checkNumberOfPages(gamePages);
  const sample = PARTS_OF_ALL_PAGES.map((part) => must(gamePages[Math.floor(part * gamePages.length)], 'a game page'));
  const pages = ['index.html', '404.html', 'play/index.html', ...sample.map((name) => `play/${name}/index.html`)];

  const mayNameIt = (page: string) => (page === 'index.html' ? 1 : 0);
  failIfAny(
    pages.filter((page) => (read(page).match(/bloody jasm/gi) ?? []).length > mayNameIt(page)),
    'these pages say Bloody JASM where they should say JASM',
  );
  failIfAny(
    pages.flatMap((page) =>
      [...read(page).matchAll(FETCHED_BY_TAG)]
        .map(([, url = '']) => url)
        .filter((url) => !TRUSTED_ADDRESS.test(url))
        .map((url) => `${page}: ${url}`),
    ),
    'these pages fetch from elsewhere',
  );
  failIfAny(
    pages.filter((page) => !/http-equiv="content-security-policy"/i.test(read(page))),
    'these pages have no content security policy',
  );
  failIfAny(
    fs
      .readdirSync(inSite('_astro'))
      .filter((file) => file.endsWith('.js') && IMPORT_OF_WORKER_ITSELF.test(read(`_astro/${file}`))),
    'these scripts import the file of a worker itself, which Safari then runs a second time',
  );
}
