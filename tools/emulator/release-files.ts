// The emulator (web/bin), which the site needs and the repository does not hold. It is a file of a
// GitHub release, and web/assets.json says which: the release, and the file's size and SHA-256. A
// release is never changed and never "the latest", so any commit always gets the emulator it was
// made with. Needs nothing but Node.
//
// usage: node tools/emulator/release-files.ts                    fetches it if it is missing; runs before every build of the site
//        node tools/emulator/release-files.ts check              only looks whether web/assets.json fits the source
//        node tools/emulator/release-files.ts release core       builds and tests the emulator, puts it in a new release
//        node tools/emulator/release-files.ts pictures           fetches the pictures of the games for shared links (web/pictures), hundreds of MB;
//                                                a site built without them shows its own picture instead
//        node tools/emulator/release-files.ts release pictures   puts those that are in no release yet in a new one
//        node tools/emulator/release-files.ts built              notes what web/bin was built from (tools/emulator/build-wasm.sh does it)
//
// `release` needs gh, signed in, and changes web/assets.json, which is then to be committed. While
// the repository is private, fetching needs gh too. JASM_ASSETS=http://... fetches from another place.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { isNumber, isRecord, isText, isTexts, listOf, mapOf, recordOf } from '../../web/src/shared/guards.ts';
import { textOf } from '../../web/src/shared/errors.ts';
import { must } from '../lib/args.ts';
import { readJson, readList } from '../library/list.ts';

const top = path.join(import.meta.dirname, '../..');
const at = (...p: string[]) => path.join(top, ...p);
const stop = (why: string): never => {
  console.error(`error: ${why}`);
  process.exit(1);
};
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
const isAssets = recordOf<Assets>(
  {
    repo: isText,
    core: recordOf<Core>(
      { release: isText, source: isText, files: mapOf(recordOf<Released>({ size: isNumber, sum: isText }, {})) },
      {},
    ),
  },
  {
    pictures: recordOf({ packs: listOf(recordOf({ release: isText, size: isNumber, sum: isText }, {})) }, {}),
  },
);
const LIST = at('web/assets.json');
const BIN = 'web/bin';
const list = readJson(LIST, isAssets);
const save = () => fs.writeFileSync(LIST, JSON.stringify(list, null, 2) + '\n');
const short = (h: string) => h.slice(0, 12);
const size = (n: number) => (n < 1e6 ? `${Math.round(n / 1000)} KB` : `${(n / 1e6).toFixed(1)} MB`);
const run = (cmd: string, args: string[], env?: NodeJS.ProcessEnv) =>
  execFileSync(cmd, args, { cwd: top, encoding: 'utf8', env: { ...process.env, ...env } }).trim();
/** Runs something that takes a while, and shows what it says. */
const show = (cmd: string, args: string[]) => void execFileSync(cmd, args, { cwd: top, stdio: 'inherit' });

async function sum(file: string): Promise<string> {
  const h = createHash('sha256');
  await pipeline(fs.createReadStream(file), h);
  return h.digest('hex');
}

/** A fingerprint of all that goes into the emulator: its source and how it is built. */
function source(): string {
  const h = createHash('sha256');
  const files = ['core', 'wasm'].flatMap((d) =>
    fs
      .readdirSync(at(d), { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.blood'))
      .map((f) => `${d}/${f.split(path.sep).join('/')}`),
  );
  for (const f of [...files, 'workspace.blood', 'tools/emulator/build-wasm.sh'].sort()) {
    const b = fs.readFileSync(at(f));
    h.update(`${f}\0${b.length}\0`).update(b);
  }
  return h.digest('hex');
}

// Beside the files stands where they came from, so that one made here is never taken for an old
// download, nor an old download for one made here: { file: { sum, source } }, `source` when built.
// Beside the pictures: which packs are here, and the names of all that are in one.
interface Made {
  sum: string;
  source?: string;
}
const isMade = recordOf<Made>({ sum: isText }, { source: isText });
const note = (group: 'bin' | 'pictures') => at('web', group, '.from.json');
const notes = (group: 'bin' | 'pictures'): Record<string, unknown> => {
  try {
    return readJson(note(group), isRecord);
  } catch {
    return {};
  }
};
const jot = (group: 'bin' | 'pictures', name: string, o: Made | string[]) =>
  fs.writeFileSync(note(group), JSON.stringify({ ...notes(group), [name]: o }));
const noted = (name: 'packs' | 'names'): string[] => {
  const v = notes('pictures')[name];
  return isTexts(v) ? v : [];
};

async function fetchTo(file: string, tag: string, name: string, want: { sum: string }): Promise<void> {
  const part = `${file}.part`;
  const from = `${process.env.JASM_ASSETS ?? `https://github.com/${list.repo}/releases/download`}/${tag}/${name}`;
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
      why = `${from}: ${textOf(e instanceof Error && e.cause ? e.cause : e)}`;
    }
  }
  // GitHub says 404 to strangers while the repository is private.
  if (why && !process.env.JASM_ASSETS) {
    const gh = spawnSync('gh', ['release', 'download', tag, '-R', list.repo, '-p', name, '-O', part, '--clobber'], {
      encoding: 'utf8',
    });
    why = gh.status === 0 ? null : `${why}; gh: ${gh.error ? 'not installed' : gh.stderr.trim()}`;
  }
  if (why) {
    fs.rmSync(part, { force: true });
    stop(`could not fetch ${name} of ${tag}\n  ${why}`);
  }
  const got = await sum(part);
  if (got !== want.sum) {
    fs.rmSync(part);
    stop(`${name} of ${tag} is not the file web/assets.json names\n  expected ${want.sum}\n  got      ${got}`);
  }
  fs.renameSync(part, file);
}

const stale = `the emulator's source is not the one ${list.core.release} was built from.
  To try it here:   sh tools/emulator/build-wasm.sh
  To put it online: node tools/emulator/release-files.ts release core, then commit web/assets.json`;

async function get(): Promise<void> {
  const now = source();
  const { release: tag, files } = list.core;
  fs.mkdirSync(at(BIN), { recursive: true });
  for (const [name, want] of Object.entries(files)) {
    const file = at(BIN, name);
    const from = notes('bin')[name];
    const have = fs.existsSync(file) ? await sum(file) : null;
    const released = list.core.source === now;
    if (have === want.sum && released) continue;
    if (have && isMade(from) && from.sum === have && from.source === now) {
      console.log(`${name}: the one made here (${short(have)}), not ${tag}`);
      continue;
    }
    if (!released) stop(stale);
    await fetchTo(file, tag, name, want);
    jot('bin', name, { sum: want.sum });
    console.log(`${name}: ${size(want.size)} from ${tag}`);
  }
}

const EMULATOR = 'jasm.wasm';
const measured = async (): Promise<Released> => {
  const file = at(BIN, EMULATOR);
  return { size: fs.statSync(file).size, sum: await sum(file) };
};
const isReleased = (made: Released) => made.sum === list.core.files[EMULATOR]?.sum;

async function noteBuild(): Promise<void> {
  const made = await measured();
  const src = source();
  jot('bin', EMULATOR, { sum: made.sum, source: src });
  if (!isReleased(made) || list.core.source === src) return;
  list.core.source = src;
  save();
  console.log(`the same bytes as ${list.core.release}: web/assets.json now names this source, no release is needed`);
}

async function release(): Promise<void> {
  if (run('git', ['status', '--porcelain', '--', 'core', 'wasm', 'workspace.blood', 'tools/emulator/build-wasm.sh']))
    stop('the emulator has changes that are not committed');
  show('sh', ['tools/emulator/build-wasm.sh']);
  show('blood', ['test']);
  if (fs.statSync(at('web/bin/jasm.wasm')).size >= 1e6)
    stop('the emulator is a megabyte or more; is wasm-opt missing?');
  const file = await measured();
  if (isReleased(file)) {
    console.log(`the same file as ${list.core.release}: no new release`);
    return;
  }
  const head = run('git', ['rev-parse', 'HEAD']);
  if (!run('git', ['branch', '-r', '--contains', head])) stop('push this commit first: the release is made from it');
  const src = source();
  const tags: unknown = JSON.parse(run('gh', ['release', 'list', '-R', list.repo, '-L', '1000', '--json', 'tagName']));
  const isTags = listOf(recordOf<{ tagName: string }>({ tagName: isText }, {}));
  if (!isTags(tags)) return stop('gh did not name the releases');
  const last = Math.max(0, ...tags.map((t) => +(/^core-(\d+)$/.exec(t.tagName)?.[1] ?? 0)));
  const tag = `core-${1 + last}`;
  const text = `The emulator for the website, built from ${head}.\n\n| File | Size | SHA-256 |\n| --- | --- | --- |\n| ${EMULATOR} | ${file.size.toLocaleString('en')} bytes | \`${file.sum}\` |\n`;
  console.log(
    run('gh', [
      'release',
      'create',
      tag,
      at(BIN, EMULATOR),
      '-R',
      list.repo,
      '--target',
      head,
      '--title',
      `Emulator ${1 + last}`,
      '--notes',
      text,
      '--latest=true',
    ]),
  );
  list.core = { release: tag, source: src, files: { [EMULATOR]: file } };
  save();
  jot('bin', EMULATOR, { sum: file.sum, source: src });
  console.log(`${tag} is made. Now commit web/assets.json.`);
}

// The pictures of the games (tools/library/cards.py) come in packs, each a release: a later one only has what is new.
const SHOWN = at('web/pictures');
/** GNU tar warns of each attribute macOS puts into a tar, thousands of lines for a pack; only what went wrong is worth saying. */
function untar(args: string[]): string {
  const { status, stdout, stderr, error } = spawnSync('tar', args, { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (status)
    stop(
      `tar ${args[0]}: ${
        error?.message ??
        stderr
          .split('\n')
          .filter((l) => l && !/unknown extended header/.test(l))
          .slice(0, 10)
          .join('\n')
      }`,
    );
  if (error) stop(`tar ${args[0]}: ${error.message}`);
  return stdout;
}
async function pictures(): Promise<void> {
  fs.mkdirSync(SHOWN, { recursive: true });
  const had = new Set(noted('packs'));
  for (const p of list.pictures?.packs ?? []) {
    if (had.has(p.release)) continue;
    const file = path.join(SHOWN, 'pictures.tar');
    await fetchTo(file, p.release, 'pictures.tar', p);
    untar(['-xf', file, '-C', SHOWN]);
    jot('pictures', 'names', [
      ...new Set([
        ...noted('names'),
        ...untar(['-tf', file])
          .split('\n')
          .map((n) => n.replace(/\.png$/, '')),
      ]),
    ]);
    fs.rmSync(file);
    had.add(p.release);
    jot('pictures', 'packs', [...had]);
    console.log(`pictures: ${size(p.size)} from ${p.release}`);
  }
}
async function releasePictures(): Promise<void> {
  const { card } = await import('../../web/src/build/share-picture-name.ts');
  const { games } = readList();
  const want = [...new Set(games.map(card))];
  const none = want.filter((c) => !fs.existsSync(path.join(SHOWN, `${c}.png`)));
  if (none.length)
    stop(
      `${none.length} of ${want.length} pictures are missing. tools/library/build.sh WORK -f cards -u cards makes them.`,
    );
  const packs = list.pictures?.packs ?? [];
  const out = new Set(noted('names'));
  const fresh = want.filter((c) => !out.has(c));
  if (packs.some((p) => !noted('packs').includes(p.release)))
    stop('get those that are out already first: node tools/emulator/release-files.ts pictures');
  if (!fresh.length) {
    console.log('no new pictures');
    return;
  }
  const head = run('git', ['rev-parse', 'HEAD']);
  if (!run('git', ['branch', '-r', '--contains', head])) stop('push this commit first');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pictures-'));
  const tar = path.join(dir, 'pictures.tar');
  const names = path.join(dir, 'names');
  fs.writeFileSync(names, fresh.map((c) => `${c}.png\n`).join(''));
  run('tar', ['--no-xattrs', '--no-mac-metadata', '-cf', tar, '-C', SHOWN, '-T', names], {
    COPYFILE_DISABLE: '1',
  });
  // The number says when the newest of them was drawn, which the day of the release need not be: year, month, day, hour and minute, in UTC.
  const drawn = new Date(Math.max(...fresh.map((c) => fs.statSync(path.join(SHOWN, `${c}.png`)).mtimeMs)))
    .toISOString()
    .replace(/\D/g, '')
    .slice(2, 12);
  const tag = `share-pictures-${drawn}`;
  const p = { release: tag, size: fs.statSync(tar).size, sum: await sum(tar) };
  console.log(
    run('gh', [
      'release',
      'create',
      tag,
      tar,
      '-R',
      list.repo,
      '--target',
      head,
      '--title',
      `Share pictures ${drawn}`,
      '--notes',
      `${fresh.length.toLocaleString('en')} pictures of games, shown where a link to one is shared. Made by tools/library/cards.py. The site's build fetches them.`,
      '--latest=false',
    ]),
  );
  const all = [...packs, p];
  list.pictures = { packs: all };
  save();
  jot(
    'pictures',
    'packs',
    all.map((q) => q.release),
  );
  jot('pictures', 'names', [...out, ...fresh]);
  fs.rmSync(dir, { recursive: true });
  console.log(`${tag} is made, ${size(p.size)}. Now commit web/assets.json.`);
}

const [what, group] = process.argv.slice(2);
if (!what) await get();
else if (what === 'check') {
  if (source() !== list.core.source) stop(stale);
  console.log(`the emulator's source is the one ${list.core.release} was built from`);
} else if (what === 'pictures') await pictures();
else if (what === 'release' && group === 'core') await release();
else if (what === 'release' && group === 'pictures') await releasePictures();
else if (what === 'release') stop('release core, or release pictures');
else if (what === 'built') await noteBuild();
else stop(`no such command: ${what}`);
