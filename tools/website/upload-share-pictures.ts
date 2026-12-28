import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { sharePictureName } from '../../web/src/build/share-picture-name.ts';
import { errorMessage } from '../../web/src/shared/errors.ts';
import { Args } from '../lib/args.ts';
import { inRoot } from '../lib/paths.ts';
import { readList } from '../library/list.ts';

const USAGE = `usage: node tools/website/upload-share-pictures.ts BUCKET
Puts the share pictures of all games of the list that are not there yet into share-pictures/ of the R2 bucket, then
names.txt next to them, which the build reads. Sign in first with npx wrangler login; CLOUDFLARE_ACCOUNT_ID says which account.
Cloudflare takes a thousand in five minutes. A run that was stopped goes on where it was.
What Cloudflare refuses is tried five times.
The pictures come from web/pictures: node tools/emulator/release-files.ts pictures`;
const WRANGLER = 'wrangler@4.177.0';
const FOLDER = 'share-pictures';
const NAMES = 'names.txt';
const FOR_EVER = 'public, max-age=31536000, immutable';
const ASK_EACH_TIME = 'no-cache';
const PORTION = 1000;
const PORTION_TAKES_MS = 300_000;
const ATTEMPTS = 5;

const args = new Args(USAGE);
const [bucket = ''] = args.expectRest(1);
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'share-pictures-'));
const inWork = (name: string) => path.join(work, name);

function wrangler(...words: string[]): { hasWorked: boolean; said: string } {
  const { status, stdout, stderr } = spawnSync('npx', ['--yes', WRANGLER, 'r2', ...words, '--remote'], {
    encoding: 'utf8',
    env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' },
    maxBuffer: 1 << 28,
  });
  return { hasWorked: status === 0, said: `${stdout}${stderr}` };
}

function mustWork(...words: string[]): void {
  const { hasWorked, said } = wrangler(...words);
  if (!hasWorked) throw new Error(`wrangler r2 ${words.join(' ')}:\n${said.slice(-2000)}`);
}

function namesInBucket(): string[] {
  const file = inWork('names-before.txt');
  const { hasWorked, said } = wrangler('object', 'get', `${bucket}/${FOLDER}/${NAMES}`, '--file', file);
  if (hasWorked) return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
  if (said.includes('The specified key does not exist')) return [];
  throw new Error(`${bucket}/${FOLDER}/${NAMES} cannot be read:\n${said.slice(-2000)}`);
}

const wanted = [...new Set(readList().games.map(sharePictureName))];
const fileOf = (name: string) => inRoot('web/pictures', `${name}.png`);
const notDrawn = wanted.filter((name) => !fs.existsSync(fileOf(name)));
if (notDrawn.length) throw new Error(`${notDrawn.length} of ${wanted.length} pictures are not in web/pictures`);

function upload(names: readonly string[]): void {
  fs.writeFileSync(
    inWork('pairs.json'),
    JSON.stringify(names.map((name) => ({ key: `${FOLDER}/${name}.png`, file: fileOf(name) }))),
  );
  mustWork(
    'bulk',
    'put',
    bucket,
    '--filename',
    inWork('pairs.json'),
    '--content-type',
    'image/png',
    '--cache-control',
    FOR_EVER,
  );
}

function noteNames(names: Iterable<string>): void {
  fs.writeFileSync(inWork(NAMES), `${[...names].join('\n')}\n`);
  mustWork(
    'object',
    'put',
    `${bucket}/${FOLDER}/${NAMES}`,
    '--file',
    inWork(NAMES),
    '--content-type',
    'text/plain',
    '--cache-control',
    ASK_EACH_TIME,
  );
}

async function uploadPatiently(names: readonly string[]): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      upload(names);
      noteNames([...uploaded, ...names]);
      return;
    } catch (e) {
      if (attempt === ATTEMPTS) throw e;
      const reason = /APIError.*|Error.*/.exec(errorMessage(e))?.[0] ?? errorMessage(e);
      console.log(`attempt ${attempt} of ${ATTEMPTS} failed, the next one is in five minutes: ${reason}`);
      await sleep(PORTION_TAKES_MS);
    }
  }
}

const uploaded = new Set(namesInBucket());
const missing = wanted.filter((name) => !uploaded.has(name));
console.log(`${bucket} has ${uploaded.size} pictures, ${missing.length} are missing`);
for (let start = 0; start < missing.length; start += PORTION) {
  const startedAt = Date.now();
  const portion = missing.slice(start, start + PORTION);
  await uploadPatiently(portion);
  for (const name of portion) uploaded.add(name);
  console.log(`${start + portion.length} of ${missing.length}`);
  if (start + PORTION < missing.length) await sleep(startedAt + PORTION_TAKES_MS - Date.now());
}
fs.rmSync(work, { recursive: true });
