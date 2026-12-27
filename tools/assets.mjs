// The emulator (web/bin), which the site needs and the repository does not hold. It is a file of a
// GitHub release, and web/assets.json says which: the release, and the file's size and SHA-256. A
// release is never changed and never "the latest", so any commit always gets the emulator it was
// made with. Needs nothing but Node.
//
// usage: node tools/assets.mjs                    fetches it if it is missing; runs before every build of the site
//        node tools/assets.mjs check              only looks whether web/assets.json fits the source
//        node tools/assets.mjs release core       builds and tests the emulator, puts it in a new release
//        node tools/assets.mjs pictures           fetches the pictures of the games for shared links (web/pictures), hundreds of MB;
//                                                a site built without them shows its own picture instead
//        node tools/assets.mjs release pictures   puts those that are in no release yet in a new one
//        node tools/assets.mjs built              notes what web/bin was built from (tools/wasm.sh does it)
//
// `release` needs gh, signed in, and changes web/assets.json, which is then to be committed. While
// the repository is private, fetching needs gh too. JASM_ASSETS=http://... fetches from another place.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const top = path.join(import.meta.dirname, '..');
const at = (...p) => path.join(top, ...p);
const LIST = at('web/assets.json');
const DIR = { core: 'web/bin' };
const WHAT = { core: 'emulator' };
const list = JSON.parse(fs.readFileSync(LIST, 'utf8'));
const short = (h) => h.slice(0, 12);
const size = (n) => (n < 1e6 ? `${Math.round(n / 1000)} KB` : `${(n / 1e6).toFixed(1)} MB`);
const stop = (why) => {
  console.error(`error: ${why}`);
  process.exit(1);
};
const run = (cmd, args, o = {}) => execFileSync(cmd, args, { cwd: top, encoding: 'utf8', ...o })?.trim();

async function sum(file) {
  const h = createHash('sha256');
  await pipeline(fs.createReadStream(file), h);
  return h.digest('hex');
}

/** A fingerprint of all that goes into the emulator: its source and how it is built. */
function source() {
  const h = createHash('sha256');
  const files = ['core', 'wasm'].flatMap((d) =>
    fs
      .readdirSync(at(d), { recursive: true })
      .filter((f) => f.endsWith('.blood'))
      .map((f) => `${d}/${f.split(path.sep).join('/')}`),
  );
  for (const f of [...files, 'workspace.blood', 'tools/wasm.sh'].sort()) {
    const b = fs.readFileSync(at(f));
    h.update(`${f}\0${b.length}\0`).update(b);
  }
  return h.digest('hex');
}

// Beside the files stands where they came from, so that one made here is never taken for an old
// download, nor an old download for one made here: { file: { sum, source } }, `source` when built.
const note = (group) => at(DIR[group] ?? `web/${group}`, '.from.json');
const notes = (group) => {
  try {
    return JSON.parse(fs.readFileSync(note(group), 'utf8'));
  } catch {
    return {};
  }
};
const jot = (group, name, o) => fs.writeFileSync(note(group), JSON.stringify({ ...notes(group), [name]: o }));

async function fetchTo(file, tag, name, want) {
  const part = `${file}.part`;
  const from = `${process.env.JASM_ASSETS ?? `https://github.com/${list.repo}/releases/download`}/${tag}/${name}`;
  let why;
  for (let tries = 0; tries < 3; tries++) {
    if (tries) await new Promise((go) => setTimeout(go, 1000 * 2 ** tries));
    try {
      const r = await fetch(from);
      if (r.ok) {
        await pipeline(Readable.fromWeb(r.body), fs.createWriteStream(part));
        why = null;
        break;
      }
      why = `${from} answered ${r.status}`;
      if (r.status < 500) break;
    } catch (e) {
      why = `${from}: ${e.cause?.message ?? e.message}`;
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
  To try it here:   sh tools/wasm.sh
  To put it online: node tools/assets.mjs release core, then commit web/assets.json`;

async function get() {
  const now = source();
  for (const group of Object.keys(DIR)) {
    const { release, files } = list[group];
    fs.mkdirSync(at(DIR[group]), { recursive: true });
    for (const [name, want] of Object.entries(files)) {
      const file = at(DIR[group], name);
      const from = notes(group)[name];
      const have = fs.existsSync(file) ? await sum(file) : null;
      const released = group !== 'core' || list.core.source === now;
      if (have === want.sum && released) continue;
      const own = have && (group === 'core' ? from?.sum === have && from.source === now : from?.sum !== have);
      if (own) {
        console.log(`${name}: the one made here (${short(have)}), not ${release}`);
        continue;
      }
      if (!released) stop(stale);
      await fetchTo(file, release, name, want);
      jot(group, name, { sum: want.sum });
      console.log(`${name}: ${size(want.size)} from ${release}`);
    }
  }
}

async function release(group) {
  if (!DIR[group]) stop('release core, or release pictures');
  if (group === 'core') {
    if (run('git', ['status', '--porcelain', '--', 'core', 'wasm', 'workspace.blood', 'tools/wasm.sh']))
      stop('the emulator has changes that are not committed');
    run('sh', ['tools/wasm.sh'], { stdio: 'inherit' });
    run('blood', ['test'], { stdio: 'inherit' });
    if (fs.statSync(at('web/bin/jasm.wasm')).size >= 1e6)
      stop('the emulator is a megabyte or more; is wasm-opt missing?');
  }
  // The tag has to stand on a commit GitHub knows, and one that holds this source.
  const head = run('git', ['rev-parse', 'HEAD']);
  if (!run('git', ['branch', '-r', '--contains', head])) stop('push this commit first: the release is made from it');
  const names = ['jasm.wasm'];
  const files = {};
  for (const n of names) files[n] = { size: fs.statSync(at(DIR[group], n)).size, sum: await sum(at(DIR[group], n)) };
  const was = list[group];
  const same = JSON.stringify(files) === JSON.stringify(was.files) && was.release;
  const write = (o) => {
    list[group] = o;
    fs.writeFileSync(LIST, JSON.stringify(list, null, 2) + '\n');
  };
  const src = group === 'core' ? { source: source() } : {};
  if (same) {
    write({ ...was, ...src });
    console.log(`the same files as ${was.release}: no new release`);
    return;
  }
  const tags = JSON.parse(run('gh', ['release', 'list', '-R', list.repo, '-L', '1000', '--json', 'tagName'])).map(
    (r) => r.tagName,
  );
  const tag = `${group}-${1 + Math.max(0, ...tags.filter((t) => t.startsWith(`${group}-`)).map((t) => +t.slice(group.length + 1) || 0))}`;
  const text = `The ${WHAT[group]} for the website, built from ${head}.\n\n| File | Size | SHA-256 |\n| --- | --- | --- |\n${names.map((n) => `| ${n} | ${files[n].size.toLocaleString('en')} bytes | \`${files[n].sum}\` |`).join('\n')}\n`;
  console.log(
    run('gh', [
      'release',
      'create',
      tag,
      ...names.map((n) => at(DIR[group], n)),
      '-R',
      list.repo,
      '--target',
      head,
      '--title',
      `${WHAT[group][0].toUpperCase()}${WHAT[group].slice(1)} ${tag.slice(group.length + 1)}`,
      '--notes',
      text,
      `--latest=${group === 'core'}`,
    ]),
  );
  write({ release: tag, ...src, files });
  for (const n of names) jot(group, n, { sum: files[n].sum, ...src });
  console.log(`${tag} is made. Now commit web/assets.json.`);
}

// The pictures of the games (tools/library/cards.py) come in packs, each a release: a later one only has what is new.
const SHOWN = at('web/pictures');
/** GNU tar warns of each attribute macOS puts into a tar, thousands of lines for a pack; only what went wrong is worth saying. */
function untar(args) {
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
async function pictures() {
  fs.mkdirSync(SHOWN, { recursive: true });
  const had = new Set(notes('pictures').packs);
  for (const p of list.pictures?.packs ?? []) {
    if (had.has(p.release)) continue;
    const file = path.join(SHOWN, 'pictures.tar');
    await fetchTo(file, p.release, 'pictures.tar', p);
    untar(['-xf', file, '-C', SHOWN]);
    jot('pictures', 'names', [
      ...new Set([
        ...(notes('pictures').names ?? []),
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
async function releasePictures() {
  const { card } = await import('../web/src/card.ts');
  const games = JSON.parse(fs.readFileSync(at('web/catalog/archive.json'), 'utf8')).games;
  const want = [...new Set(games.map(card))];
  const none = want.filter((c) => !fs.existsSync(path.join(SHOWN, `${c}.png`)));
  if (none.length)
    stop(
      `${none.length} of ${want.length} pictures are missing. tools/library/build.sh WORK -f cards -u cards makes them.`,
    );
  const packs = list.pictures?.packs ?? [];
  const out = new Set(notes('pictures').names ?? []);
  const fresh = want.filter((c) => !out.has(c));
  if (packs.some((p) => !(notes('pictures').packs ?? []).includes(p.release)))
    stop('get those that are out already first: node tools/assets.mjs pictures');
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
    env: { ...process.env, COPYFILE_DISABLE: '1' },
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
  list.pictures = { packs: [...packs, p] };
  fs.writeFileSync(LIST, JSON.stringify(list, null, 2) + '\n');
  jot(
    'pictures',
    'packs',
    list.pictures.packs.map((p) => p.release),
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
else if (what === 'release') await (group === 'pictures' ? releasePictures() : release(group));
else if (what === 'built') jot('core', 'jasm.wasm', { sum: await sum(at('web/bin/jasm.wasm')), source: source() });
else stop(`no such command: ${what}`);
