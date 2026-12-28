import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { isNumber, isRecord, isString, isStringList, listOf, mapOf, recordOf } from '../../web/src/shared/guards.ts';
import { errorMessage } from '../../web/src/shared/errors.ts';
import { must } from '../lib/args.ts';
import { readJson, readList } from '../library/list.ts';

interface Released {
  size: number;
  sum: string;
}

interface Core {
  release: string;
  source: string;
  files: Record<string, Released>;
}

interface Assets {
  repo: string;
  core: Core;
  pictures?: { packs: (Released & { release: string })[] };
}

interface Origin {
  sum: string;
  source?: string;
}

type AssetGroup = 'bin' | 'pictures';

const repoRoot = path.join(import.meta.dirname, '../..');
const inRepo = (...p: string[]) => path.join(repoRoot, ...p);
const exitWithError = (why: string): never => {
  console.error(`error: ${why}`);
  process.exit(1);
};

const isAssets = recordOf<Assets>(
  {
    repo: isString,
    core: recordOf<Core>(
      { release: isString, source: isString, files: mapOf(recordOf<Released>({ size: isNumber, sum: isString }, {})) },
      {},
    ),
  },
  {
    pictures: recordOf({ packs: listOf(recordOf({ release: isString, size: isNumber, sum: isString }, {})) }, {}),
  },
);

const ASSETS_FILE = inRepo('web/assets.json');
const BIN = 'web/bin';
const EMULATOR = 'jasm.wasm';
const PICTURES_DIR = inRepo('web/pictures');
const assets = readJson(ASSETS_FILE, isAssets);

const saveAssets = () => fs.writeFileSync(ASSETS_FILE, JSON.stringify(assets, null, 2) + '\n');
const shortSum = (h: string) => h.slice(0, 12);
const readableSize = (n: number) => (n < 1e6 ? `${Math.round(n / 1000)} KB` : `${(n / 1e6).toFixed(1)} MB`);
const outputOf = (cmd: string, args: string[], env?: NodeJS.ProcessEnv) =>
  execFileSync(cmd, args, { cwd: repoRoot, encoding: 'utf8', env: { ...process.env, ...env } }).trim();
const runShown = (cmd: string, args: string[]) => void execFileSync(cmd, args, { cwd: repoRoot, stdio: 'inherit' });

async function sha256Of(file: string): Promise<string> {
  const h = createHash('sha256');
  await pipeline(fs.createReadStream(file), h);
  return h.digest('hex');
}

const BUILD_FILES = ['workspace.blood', 'tools/emulator/build-wasm.sh', 'tools/emulator/build-tools.json'];

function sourceFingerprint(): string {
  const h = createHash('sha256');
  const files = ['core', 'wasm'].flatMap((d) =>
    fs
      .readdirSync(inRepo(d), { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.blood'))
      .map((f) => `${d}/${f.split(path.sep).join('/')}`),
  );
  for (const f of [...files, ...BUILD_FILES].sort()) {
    const b = fs.readFileSync(inRepo(f));
    h.update(`${f}\0${b.length}\0`).update(b);
  }
  return h.digest('hex');
}

const isOrigin = recordOf<Origin>({ sum: isString }, { source: isString });
const originsFile = (group: AssetGroup) => inRepo('web', group, '.from.json');
const readOrigins = (group: AssetGroup): Record<string, unknown> => {
  try {
    return readJson(originsFile(group), isRecord);
  } catch {
    return {};
  }
};
const writeOrigin = (group: AssetGroup, name: string, o: Origin | string[]) =>
  fs.writeFileSync(originsFile(group), JSON.stringify({ ...readOrigins(group), [name]: o }));
const notedPictures = (name: 'packs' | 'names'): string[] => {
  const v = readOrigins('pictures')[name];
  return isStringList(v) ? v : [];
};

async function fetchTo(file: string, tag: string, name: string, want: { sum: string }): Promise<void> {
  const part = `${file}.part`;
  const from = `${process.env.JASM_ASSETS ?? `https://github.com/${assets.repo}/releases/download`}/${tag}/${name}`;
  let why: string | null = null;
  for (let tries = 0; tries < 3; tries++) {
    if (tries) await new Promise((go) => setTimeout(go, 1000 * 2 ** tries));
    try {
      const r = await fetch(from);
      if (r.ok) {
        await pipeline(must(r.body, `what ${from} holds`), fs.createWriteStream(part));
        why = null;
        break;
      }
      why = `${from} answered ${r.status}`;
      if (r.status < 500) break;
    } catch (e) {
      why = `${from}: ${errorMessage(e instanceof Error && e.cause ? e.cause : e)}`;
    }
  }
  if (why && !process.env.JASM_ASSETS) {
    const gh = spawnSync('gh', ['release', 'download', tag, '-R', assets.repo, '-p', name, '-O', part, '--clobber'], {
      encoding: 'utf8',
    });
    why = gh.status === 0 ? null : `${why}; gh: ${gh.error ? 'not installed' : gh.stderr.trim()}`;
  }
  if (why) {
    fs.rmSync(part, { force: true });
    exitWithError(`could not fetch ${name} of ${tag}\n  ${why}`);
  }
  const got = await sha256Of(part);
  if (got !== want.sum) {
    fs.rmSync(part);
    exitWithError(`${name} of ${tag} is not the file web/assets.json names\n  expected ${want.sum}\n  got      ${got}`);
  }
  fs.renameSync(part, file);
}

const staleMessage = `the emulator's source is not the one ${assets.core.release} was built from.
  To try it here:   sh tools/emulator/build-wasm.sh
  To put it online: node tools/emulator/release-files.ts release core, then commit web/assets.json`;

async function fetchEmulator(): Promise<void> {
  const fingerprint = sourceFingerprint();
  const { release: tag, files } = assets.core;
  fs.mkdirSync(inRepo(BIN), { recursive: true });
  for (const [name, want] of Object.entries(files)) {
    const file = inRepo(BIN, name);
    const from = readOrigins('bin')[name];
    const present = fs.existsSync(file) ? await sha256Of(file) : null;
    const isSourceReleased = assets.core.source === fingerprint;
    if (present === want.sum && isSourceReleased) continue;
    if (present && isOrigin(from) && from.sum === present && from.source === fingerprint) {
      console.log(`${name}: the one made here (${shortSum(present)}), not ${tag}`);
      continue;
    }
    if (!isSourceReleased) exitWithError(staleMessage);
    await fetchTo(file, tag, name, want);
    writeOrigin('bin', name, { sum: want.sum });
    console.log(`${name}: ${readableSize(want.size)} from ${tag}`);
  }
}

const measureEmulator = async (): Promise<Released> => {
  const file = inRepo(BIN, EMULATOR);
  return { size: fs.statSync(file).size, sum: await sha256Of(file) };
};
const isReleasedEmulator = (made: Released) => made.sum === assets.core.files[EMULATOR]?.sum;

async function noteBuild(): Promise<void> {
  const made = await measureEmulator();
  const fingerprint = sourceFingerprint();
  writeOrigin('bin', EMULATOR, { sum: made.sum, source: fingerprint });
  if (!isReleasedEmulator(made) || assets.core.source === fingerprint) return;
  assets.core.source = fingerprint;
  saveAssets();
  console.log(`the same bytes as ${assets.core.release}: web/assets.json now names this source, no release is needed`);
}

async function expectReleasedEmulator(): Promise<void> {
  const { release } = assets.core;
  const { sum } = await measureEmulator();
  const wanted = assets.core.files[EMULATOR]?.sum;
  if (sum !== wanted)
    exitWithError(`the emulator built here is not that of ${release}\n  expected ${wanted}\n  got      ${sum}`);
  console.log(`the emulator built here is that of ${release}, byte for byte`);
}

async function releaseEmulator(): Promise<void> {
  if (outputOf('git', ['status', '--porcelain', '--', 'core', 'wasm', ...BUILD_FILES]))
    exitWithError('the emulator has changes that are not committed');
  runShown('sh', ['tools/emulator/build-wasm.sh']);
  runShown('blood', ['test']);
  if (fs.statSync(inRepo('web/bin/jasm.wasm')).size >= 1e6) exitWithError('the emulator is a megabyte or more');
  const file = await measureEmulator();
  if (isReleasedEmulator(file)) {
    console.log(`the same file as ${assets.core.release}: no new release`);
    return;
  }
  const head = outputOf('git', ['rev-parse', 'HEAD']);
  if (!outputOf('git', ['branch', '-r', '--contains', head]))
    exitWithError('push this commit first: the release is made from it');
  const fingerprint = sourceFingerprint();
  const tags: unknown = JSON.parse(
    outputOf('gh', ['release', 'list', '-R', assets.repo, '-L', '1000', '--json', 'tagName']),
  );
  const isTags = listOf(recordOf<{ tagName: string }>({ tagName: isString }, {}));
  if (!isTags(tags)) return exitWithError('gh did not name the releases');
  const last = Math.max(0, ...tags.map((t) => +(/^core-(\d+)$/.exec(t.tagName)?.[1] ?? 0)));
  const tag = `core-${1 + last}`;
  const text = `The emulator for the website, built from ${head}.\n\n| File | Size | SHA-256 |\n| --- | --- | --- |\n| ${EMULATOR} | ${file.size.toLocaleString('en')} bytes | \`${file.sum}\` |\n`;
  console.log(
    outputOf('gh', [
      'release',
      'create',
      tag,
      inRepo(BIN, EMULATOR),
      '-R',
      assets.repo,
      '--target',
      head,
      '--title',
      `Emulator ${1 + last}`,
      '--notes',
      text,
      '--latest=true',
    ]),
  );
  assets.core = { release: tag, source: fingerprint, files: { [EMULATOR]: file } };
  saveAssets();
  writeOrigin('bin', EMULATOR, { sum: file.sum, source: fingerprint });
  console.log(`${tag} is made. Now commit web/assets.json.`);
}

function untar(args: string[]): string {
  const { status, stdout, stderr, error } = spawnSync('tar', args, { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (status)
    exitWithError(
      `tar ${args[0]}: ${
        error?.message ??
        stderr
          .split('\n')
          .filter((l) => l && !/unknown extended header/.test(l))
          .slice(0, 10)
          .join('\n')
      }`,
    );
  if (error) exitWithError(`tar ${args[0]}: ${error.message}`);
  return stdout;
}

async function fetchPictures(): Promise<void> {
  fs.mkdirSync(PICTURES_DIR, { recursive: true });
  const had = new Set(notedPictures('packs'));
  for (const p of assets.pictures?.packs ?? []) {
    if (had.has(p.release)) continue;
    const file = path.join(PICTURES_DIR, 'pictures.tar');
    await fetchTo(file, p.release, 'pictures.tar', p);
    untar(['-xf', file, '-C', PICTURES_DIR]);
    writeOrigin('pictures', 'names', [
      ...new Set([
        ...notedPictures('names'),
        ...untar(['-tf', file])
          .split('\n')
          .map((n) => n.replace(/\.png$/, '')),
      ]),
    ]);
    fs.rmSync(file);
    had.add(p.release);
    writeOrigin('pictures', 'packs', [...had]);
    console.log(`pictures: ${readableSize(p.size)} from ${p.release}`);
  }
}

async function releasePictures(): Promise<void> {
  const { sharePictureName } = await import('../../web/src/build/share-picture-name.ts');
  const { games } = readList();
  const want = [...new Set(games.map(sharePictureName))];
  const missing = want.filter((c) => !fs.existsSync(path.join(PICTURES_DIR, `${c}.png`)));
  if (missing.length)
    exitWithError(
      `${missing.length} of ${want.length} pictures are missing. sh tools/library/build.sh WORK -f pictures -u pictures makes them.`,
    );
  const packs = assets.pictures?.packs ?? [];
  const released = new Set(notedPictures('names'));
  const unreleased = want.filter((c) => !released.has(c));
  if (packs.some((p) => !notedPictures('packs').includes(p.release)))
    exitWithError('get those that are out already first: node tools/emulator/release-files.ts pictures');
  if (!unreleased.length) {
    console.log('no new pictures');
    return;
  }
  const head = outputOf('git', ['rev-parse', 'HEAD']);
  if (!outputOf('git', ['branch', '-r', '--contains', head])) exitWithError('push this commit first');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pictures-'));
  const tar = path.join(dir, 'pictures.tar');
  const names = path.join(dir, 'names');
  fs.writeFileSync(names, unreleased.map((c) => `${c}.png\n`).join(''));
  outputOf('tar', ['--no-xattrs', '--no-mac-metadata', '-cf', tar, '-C', PICTURES_DIR, '-T', names], {
    COPYFILE_DISABLE: '1',
  });
  const drawn = new Date(Math.max(...unreleased.map((c) => fs.statSync(path.join(PICTURES_DIR, `${c}.png`)).mtimeMs)))
    .toISOString()
    .replace(/\D/g, '')
    .slice(2, 12);
  const tag = `share-pictures-${drawn}`;
  const p = { release: tag, size: fs.statSync(tar).size, sum: await sha256Of(tar) };
  console.log(
    outputOf('gh', [
      'release',
      'create',
      tag,
      tar,
      '-R',
      assets.repo,
      '--target',
      head,
      '--title',
      `Share pictures ${drawn}`,
      '--notes',
      `${unreleased.length.toLocaleString('en')} pictures of games, shown where a link to one is shared. Made by tools/library/pictures.py. The site's build fetches them.`,
      '--latest=false',
    ]),
  );
  const all = [...packs, p];
  assets.pictures = { packs: all };
  saveAssets();
  writeOrigin(
    'pictures',
    'packs',
    all.map((q) => q.release),
  );
  writeOrigin('pictures', 'names', [...released, ...unreleased]);
  fs.rmSync(dir, { recursive: true });
  console.log(`${tag} is made, ${readableSize(p.size)}. Now commit web/assets.json.`);
}

const [what, group] = process.argv.slice(2);
if (!what) await fetchEmulator();
else if (what === 'check') {
  if (sourceFingerprint() !== assets.core.source) exitWithError(staleMessage);
  console.log(`the emulator's source is the one ${assets.core.release} was built from`);
} else if (what === 'pictures') await fetchPictures();
else if (what === 'release' && group === 'core') await releaseEmulator();
else if (what === 'release' && group === 'pictures') await releasePictures();
else if (what === 'release') exitWithError('release core, or release pictures');
else if (what === 'built') await noteBuild();
else if (what === 'same') await expectReleasedEmulator();
else exitWithError(`no such command: ${what}`);
