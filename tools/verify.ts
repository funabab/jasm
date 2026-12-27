// The one command that says whether a change is all right. Each line is a check, and one that fails
// says what to run or to do about it.
//
//   node tools/verify.ts quick      seconds: before every commit (tools/hooks/pre-commit does it)
//   node tools/verify.ts ci         a minute or two: also builds the site and sees that games play; what GitHub runs for every pull request
//   node tools/verify.ts full       minutes: also how everything looks, moves and is reached, in Chrome; here, before saying that something is done and before pushing
//   node tools/verify.ts release    also Safari's engine and, where Blood is installed, the emulator from its source; before a release
//   node tools/verify.ts LEVEL --only NAME,NAME
//   node tools/verify.ts hook       switches on the check before every commit
//
// Needs `npm install` here and in web/, and from `ci` on Chrome, Python and a JDK.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { isStringList } from '../web/src/shared/guards.ts';
import { errorMessage } from '../web/src/shared/errors.ts';
import { Args, must } from './lib/args.ts';
import { readJson, readList } from './library/list.ts';
const top = path.join(import.meta.dirname, '..');
const at = (...p: string[]) => path.join(top, ...p);
const LEVELS = ['quick', 'ci', 'full', 'release'] as const;
const rank = (l: string) => LEVELS.findIndex((x) => x === l);
const args = new Args();
const only = args.value('--only')?.split(',');
const level = args.rest[0] ?? 'quick';
const git = (...a: string[]) => execFileSync('git', a, { cwd: top, encoding: 'utf8', maxBuffer: 1 << 26 });

if (level === 'hook') {
  // Not where there is no repository (a downloaded copy), nor over somebody's own hooks.
  const had = spawnSync('git', ['config', 'core.hooksPath'], { cwd: top, encoding: 'utf8' });
  if (fs.existsSync(at('.git')) && !had.stdout.trim()) git('config', 'core.hooksPath', 'tools/hooks');
  // Who wrote a line is not whoever laid it out: `git blame` passes over the commits that only formatted.
  if (fs.existsSync(at('.git'))) git('config', 'blame.ignoreRevsFile', '.git-blame-ignore-revs');
  process.exit(0);
}
if (rank(level) < 0) {
  console.error(`usage: node tools/verify.ts ${LEVELS.join('|')} [--only NAME,NAME]`);
  process.exit(2);
}

/** Runs a command; what it printed if it failed. */
const run = (cmd: string, a: string[] = []) =>
  new Promise<string>((ok, no) => {
    const p = spawn(cmd, a, { cwd: top, env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' } });
    let out = '';
    for (const s of [p.stdout, p.stderr])
      s.on('data', (d: Buffer) => {
        out += d.toString();
      });
    p.on('error', (e) => no(new Error(`${cmd}: ${e.message}`)));
    p.on('close', (code) => (code ? no(new Error(out.trim() || `${cmd} ended with ${code}`)) : ok(out)));
  });
const node = (...a: string[]) => run(process.execPath, a);
/** What is in the repository, or would be with the next commit. */
const files = git('ls-files', '-co', '--exclude-standard')
  .split('\n')
  .filter((f) => f && fs.existsSync(at(f)));
const like = (re: RegExp) => files.filter((f) => re.test(f));
const read = (f: string) => fs.readFileSync(at(f), 'utf8');
const wrong = (all: string[], why: string) => {
  if (all.length) throw new Error(`${why}:\n${all.slice(0, 20).join('\n')}`);
};
async function each(all: string[], f: (one: string) => Promise<unknown>): Promise<void> {
  const rest = [...all];
  const bad: string[] = [];
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      for (let one = rest.shift(); one !== undefined; one = rest.shift())
        await f(one).catch((e: unknown) => bad.push(errorMessage(e)));
    }),
  );
  wrong(bad, 'these fail');
}

// ---------------------------------------------------------------- quick
async function syntax(): Promise<void> {
  await each(like(/\.m?js$/), (f) => node('--check', f));
  await run('python3', [
    '-I',
    '-c',
    'import ast, sys\nfor f in sys.argv[1:]: ast.parse(open(f, encoding="utf8").read(), f)',
    ...like(/\.py$/),
  ]);
  await each(like(/\.sh$|^tools\/hooks\//), (f) => run('sh', ['-n', f]));
  // The settings of TypeScript have remarks in them, and it reads them itself (`types`).
  const plain = like(/\.json$/).filter((f) => !/tsconfig[\w.]*\.json$/.test(f));
  await each(plain, async (f) => {
    // A name that is there twice loses what stands at the first one, without a word (tools/library/known.json did).
    const text = read(f);
    JSON.parse(text);
    if (/^tools\/.*\.json$|^web\/assets/.test(f)) {
      const top = [...text.matchAll(/^ "([^"]+)":/gm)].flatMap((m) => m[1] ?? []);
      wrong(
        top.filter((k, i) => top.indexOf(k) !== i),
        `${f} has names twice`,
      );
    }
  });
}
/** The programs that `npm install` brought into this folder. */
const tool = (name: string, ...a: string[]) => {
  const f = at('node_modules', name, 'bin', name === 'typescript' ? 'tsc' : name);
  if (!fs.existsSync(f)) throw new Error(`${name} is missing: run npm install in the folder of the repository`);
  return node(f, ...a);
};
const format = () => tool('oxfmt', '--check');
const lint = () => tool('oxlint', '--format', 'unix');
/** The parts that run somewhere else each, see tsconfig.base.json. */
const PARTS = [
  'tools',
  'tests',
  'web/src/emulator/workers',
  'web/tsconfig.astro.json',
  'web/src/emulator/audio',
  'web/src/service-worker',
];
async function types(): Promise<void> {
  wrong(
    like(/\.(m?ts|m?js|astro)$/).filter(
      (f) => /@ts-(nocheck|ignore|expect-error)/.test(read(f)) && f !== 'tools/verify.ts',
    ),
    'the types are not checked there: mend them instead',
  );
  const said = await Promise.allSettled(
    PARTS.map((p) => tool('typescript', '-p', p, '--runExternalCode', '--pretty', 'false')),
  );
  wrong(
    [...new Set(said.flatMap((r) => (r.status === 'rejected' ? errorMessage(r.reason).split('\n') : [])))],
    'the types do not fit',
  );
}
function repository(): void {
  wrong(
    like(/\.(jar|jad|class|rom)$/i).filter((f) => f !== 'web/demo/red-route.jar'),
    'games are not ours to keep here; tests use web/demo/red-route.jar and those made from tests/*.java',
  );
  wrong(
    files.filter((f) => fs.statSync(at(f)).size > 1e6 && f !== 'web/catalog/archive.json'),
    'files of more than a megabyte belong into a release (tools/emulator/release-files.ts), not into the repository',
  );
  wrong(like(/(^|\/)(\.env.*|.*\.(pem|key|p12)|credentials.*)$/), 'these look like secrets');
}
function design(): void {
  // docs/design.md: corners are cut from dots, never rounded.
  wrong(
    like(/^web\/src\/(?!emulator\/).*\.(css|astro)$/).flatMap((f) =>
      read(f)
        .split('\n')
        .flatMap((l, n) => (/border-(\w+-)*radius\s*:(?!\s*0)/.test(l) ? [`${f}:${n + 1}`] : [])),
    ),
    'border-radius is not used (docs/design.md)',
  );
}
// ---------------------------------------------------------------- ci and full
const dist = (...p: string[]) => at('web/dist', ...p);
const KB = (n: number) => `${Math.round(n / 1000).toLocaleString('en')} KB`;
function budgets(): string {
  const all = fs.readdirSync(dist('_astro'));
  const size = (f: string) => fs.statSync(dist(f)).size;
  const zip = (f: string) => zlib.gzipSync(fs.readFileSync(dist(f)), { level: 9 }).length;
  const one = (re: RegExp) =>
    `_astro/${must(
      all.find((f) => re.test(f)),
      `${re} in the build`,
    )}`;
  const sw = fs.readFileSync(dist('sw.js'), 'utf8');
  const list: unknown = JSON.parse(/\[("[^\]]*")\]/.exec(sw)?.[0] ?? 'null');
  if (!isStringList(list) || /__VERSION__|__FILES__/.test(sw))
    throw new Error(
      'sw.js was not filled in: web/src/integrations/service-worker.ts did not find its marks in web/src/service-worker/service-worker.js',
    );
  const kept = list.map((f) => (/\/$|^$/.test(f) ? f + 'index.html' : f));
  wrong(
    kept.filter((f) => !fs.existsSync(dist(f))),
    'sw.js names files that are not there',
  );
  const said: string[] = [];
  const most = (what: string, n: number, limit: number) => {
    said.push(`${what} ${KB(n)}`);
    if (n > limit)
      throw new Error(
        `${what}: ${n.toLocaleString('en')} bytes, more than the ${limit.toLocaleString('en')} agreed on (tools/verify.ts, budgets)`,
      );
  };
  most('emulator', size(one(/^jasm\..*\.wasm$/)), 999999);
  most(
    'player without a connection',
    kept.reduce((n, f) => n + size(f), 0),
    2.3e6,
  );
  most('landing page, packed', zip('index.html'), 20000);
  most('page of the player, packed', zip('play/index.html'), 19000);
  most(
    'scripts of the player, packed',
    kept.filter((f) => f.endsWith('.js')).reduce((n, f) => n + zip(f), 0),
    200000,
  );
  return said.join(', ');
}
function built(): void {
  const games = readList().games.length;
  const pages = fs.readdirSync(dist('play')).filter((f) => f !== 'index.html');
  const pick = [0, 0.2, 0.4, 0.6, 0.8].map((x) => `play/${pages[Math.floor(x * pages.length)]}/index.html`);
  const file = at('web/catalog/hidden.json');
  const hidden = fs.existsSync(file) ? readJson(file, isStringList) : [];
  if (!hidden.length && pages.length !== games) throw new Error(`${games} games, but ${pages.length} pages`);
  // Visitors see JASM; only the large letters at the foot of the landing page name the language it is written in.
  const text = (f: string) => fs.readFileSync(dist(f), 'utf8');
  const all = ['index.html', '404.html', 'play/index.html', ...pick];
  wrong(
    all.filter((f) => (text(f).match(/bloody jasm/gi) ?? []).length > (f === 'index.html' ? 1 : 0)),
    'these pages say Bloody JASM where they should say JASM',
  );
  // Nobody else is asked for anything.
  const ours =
    /^https:\/\/((\*|www|web)\.)?(archive\.org|github\.com|funabab\.github\.io|blood-lang\.org|www\.w3\.org|schema\.org)\b/;
  wrong(
    all.flatMap((f) =>
      [...text(f).matchAll(/<(?:script|img|link|iframe|source|video|audio)\b[^>]*?(?:src|href)="(https?:[^"]+)"/g)]
        .flatMap((m) => m[1] ?? [])
        .filter((u) => !ours.test(u))
        .map((u) => `${f}: ${u}`),
    ),
    'these pages fetch from elsewhere',
  );
  wrong(
    all.filter((f) => !/http-equiv="content-security-policy"/i.test(text(f))),
    'these pages have no content security policy',
  );
}
const jar = async (name: string) => {
  const f = at('.blood', `${name}.jar`);
  const from = at('tests/games', `${name.slice(0, 1).toUpperCase()}${name.slice(1)}.java`);
  fs.mkdirSync(at('.blood'), { recursive: true });
  if (!fs.existsSync(f) || fs.statSync(f).mtimeMs < fs.statSync(from).mtimeMs)
    await run('python3', ['tests/emulator/class_library.py', `--${name}`, f]);
  return f;
};
let server: Promise<string> | undefined;
/** The built site on a port nobody else has. */
const site = () =>
  (server ??= (async () => {
    const port = await new Promise<number>((ok, no) => {
      const s = net.createServer().listen(0, '127.0.0.1', () => {
        const a = s.address();
        s.close(() => (a && typeof a === 'object' ? ok(a.port) : no(new Error('no port is free'))));
      });
    });
    const p = spawn(process.execPath, ['tools/website/serve.ts', String(port)], {
      cwd: top,
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    process.on('exit', () => p.kill());
    await new Promise<unknown>((ok, no) => {
      p.stdout.once('data', ok);
      p.once('exit', () => no(new Error('tools/website/serve.ts ended')));
    });
    return `http://localhost:${port}`;
  })());
const LAST = 'sound,controller,dropped,typing,typing by controller,in a hurry'; // these measure time, so nothing else runs beside them
// What GitHub plays: whether the player works, and nothing about how it looks, moves or how long it takes.
// Its minutes cost money, so a part comes in here only if it is short and guards what a visitor would lose.
const WORKS = 'pages,files,storage,moved,offline,adult,damaged,only the list,site down,app';
async function browser(...which: string[]): Promise<string> {
  const out = await node('tests/browser/run.ts', await site(), ...which).catch((e: unknown) => {
    throw new Error(
      errorMessage(e)
        .split('\n')
        .filter((l) => !l.startsWith('ok '))
        .join('\n'),
    );
  });
  if (level === 'release' && /left out/.test(out))
    throw new Error('WebKit is missing: npx playwright-core install webkit');
  const lost = out.match(/^left out .*/gm)?.map((l) => l.slice(9).replace(/:.*/, ''));
  return (out.trim().split('\n').at(-1) ?? '') + (lost ? `; left out here: ${lost.join(', ')}` : '');
}

/** name, level, what it does, what to do when it fails; those with `after` wait for that one. */
type Check = [name: string, level: (typeof LEVELS)[number], check: () => unknown, help: string, after?: string];
const CHECKS: Check[] = [
  ['syntax', 'quick', syntax, 'mend the file it names'],
  ['format', 'quick', format, 'npm run format'],
  ['types', 'quick', types, 'npx tsc -p web --runExternalCode; an `any` or a cast is no way out (AGENTS.md)'],
  ['lint', 'quick', lint, 'mend the cause; what a rule is for stands in .oxlintrc.jsonc'],
  [
    'python',
    'quick',
    () => node('tools/lib/ruff.ts'),
    'npm run format mends the layout and the imports, the rest is by hand',
  ],
  [
    'unit',
    'quick',
    () => run(process.execPath, ['--test', '--test-reporter=dot', 'tests/unit/*.test.ts']),
    "node --test 'tests/unit/*.test.ts' tells more",
  ],
  [
    'list',
    'quick',
    () => node('tools/library/check.ts'),
    'the list is written by tools/library/build.sh, never by hand; decisions go into tools/library/known.json and tools/library/doubles.txt',
  ],
  ['repository', 'quick', repository, 'take the files out of the commit'],
  ['design', 'quick', design, 'docs/design.md says how it is done instead'],
  [
    'emulator',
    'ci',
    () => node('tools/emulator/release-files.ts', 'check'),
    'the site only builds with a released emulator: commit and push the source, then node tools/emulator/release-files.ts release core',
  ],
  ['build', 'ci', () => run('npm', ['run', 'build', '--prefix', 'web']), 'npm run build --prefix web'],
  ['budgets', 'ci', budgets, 'make it smaller, or agree on another limit with the owner', 'build'],
  ['pages', 'ci', built, 'see tools/verify.ts, built', 'build'],
  [
    'java',
    'ci',
    () => run('python3', ['tests/emulator/class_library.py', '--browser']),
    'the class library in the emulator does not do what tests/games/Checks.java expects',
    'build',
  ],
  [
    'screens',
    'ci',
    async () => node('tests/emulator/phone-screens.ts', await jar('screens')),
    'node tests/emulator/phone-screens.ts .blood/screens.jar',
    'java',
  ],
  [
    'letters',
    'ci',
    async () => node('tests/emulator/text-entry.ts', await jar('letters')),
    'node tests/emulator/text-entry.ts .blood/letters.jar',
    'screens',
  ],
  [
    'damage',
    'full',
    () => node('tests/emulator/damaged-games.ts', '--count', '1200'),
    'node tests/emulator/damaged-games.ts --case NUMBER --keep FILE.jar makes the damaged file again; tests/emulator/damaged-games.ts says more',
    'letters',
  ],
  [
    'browser',
    'ci',
    () => (level === 'ci' ? browser('--only', WORKS) : browser('--not', LAST)),
    'node tests/browser/run.ts --only NAME, with a server as its first lines say; --shots DIR shows what it saw',
    'letters',
  ],
  [
    'timing',
    'full',
    () =>
      browser('--only', LAST).catch(async (e: unknown) => {
        const all = errorMessage(e)
          .split('\n')
          .filter((l) => l.startsWith('FAIL'))
          .join('; ');
        return `${await browser('--only', LAST)} the second time; the first time: ${all}`;
      }),
    'it failed twice: run it alone, node tools/verify.ts full --only timing, while the computer does nothing else',
    'browser',
  ],
  [
    'storage',
    'ci',
    async () => node('tests/browser/download-cache.ts', await site()),
    'node tests/browser/download-cache.ts',
    'timing',
  ],
  [
    'core',
    'release',
    async () => {
      if (spawnSync('blood', ['--version']).error) return 'left out: Blood is not installed';
      await run('blood', ['test']);
      await run('blood', ['build', 'jasm.cli.main', '-o', '.blood/jasm']);
      await run('python3', ['tests/emulator/class_library.py']);
      return '';
    },
    'blood test; python3 tests/emulator/class_library.py',
    'storage',
  ],
];
const now = CHECKS.filter(([name, l]) => (only ? only.includes(name) : rank(l) <= rank(level)));
const ends = new Map<string, Promise<boolean>>();
let bad = 0;
let noSite = false;
if (only)
  wrong(
    only.filter((n) => !CHECKS.some(([m]) => m === n)),
    'there is no such check',
  );
/** What a check waits for: the nearest one before it that runs this time. */
const before = (name: string): string | undefined => {
  const after = CHECKS.find(([n]) => n === name)?.[4];
  return !after || ends.has(after) ? after : before(after);
};
for (const [name, , check, help] of now) {
  const after = before(name);
  ends.set(
    name,
    (async () => {
      if (after && !(await ends.get(after)) && (noSite || after === 'java')) {
        console.log(`--    ${name}: left out, since ${noSite ? 'build' : after} failed`);
        bad++;
        return false;
      }
      const t = performance.now();
      const took = () => `${((performance.now() - t) / 1000).toFixed(1)} s`;
      try {
        const said = await check();
        console.log(
          `ok    ${name}, ${took()}${typeof said === 'string' && said.trim() && said.length < 600 && !said.trim().includes('\n') ? `: ${said.trim()}` : ''}`,
        );
        return true;
      } catch (e) {
        bad++;
        if (name === 'build') noSite = true;
        console.log(
          `FAIL  ${name}, ${took()}\n${errorMessage(e)
            .split('\n')
            .slice(-40)
            .map((l) => '      ' + l)
            .join('\n')}\n      What to do: ${help}`,
        );
        return false;
      }
    })(),
  );
}
await Promise.all(ends.values());
console.log(bad ? `${bad} of ${now.length} checks failed` : `all ${now.length} checks passed`);
process.exit(bad ? 1 : 0);
