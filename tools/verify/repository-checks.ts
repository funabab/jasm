import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { errorMessage } from '../../web/src/shared/errors.ts';
import { inRoot, root } from '../lib/paths.ts';
import { failIfAny, run, runForEach, runInstalled, runPython } from './commands.ts';

const PARSE_PYTHON = `
import ast, sys
for name in sys.argv[1:]:
    ast.parse(open(name, encoding="utf8").read(), name)
`;
const TYPESCRIPT_PROJECTS = [
  'tools',
  'sdk',
  'tests',
  'web/src/emulator/workers',
  'web/tsconfig.astro.json',
  'web/src/emulator/audio',
  'web/src/service-worker',
];
const OUR_GAME = 'web/demo/red-route.jar';
const LARGE_LIST = 'web/catalog/archive.json';
const LARGEST_FILE_BYTES = 1e6;

function listFiles(): string[] {
  const command = ['ls-files', '-co', '--exclude-standard'];
  const names = execFileSync('git', command, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n');
  return names.filter((name) => name && fs.existsSync(inRoot(name)));
}

const files = listFiles();
const filesLike = (pattern: RegExp) => files.filter((file) => pattern.test(file));
const read = (file: string) => fs.readFileSync(inRoot(file), 'utf8');

async function checkJson(file: string): Promise<void> {
  const text = read(file);
  JSON.parse(text);
  if (!/^tools\/|^web\/assets/.test(file)) return;
  const names = [...text.matchAll(/^ "([^"]+)":/gm)].map(([, name = '']) => name);
  failIfAny(
    names.filter((name, i) => names.indexOf(name) !== i),
    `${file} has names twice, and only the last one counts`,
  );
}

export async function checkSyntax(): Promise<void> {
  await runPython('-I', '-c', PARSE_PYTHON, ...filesLike(/\.py$/));
  await runForEach(filesLike(/\.sh$|^tools\/hooks\//), (file) => run('sh', ['-n', file]));
  await runForEach(
    filesLike(/\.json$/).filter((file) => !/tsconfig[\w.]*\.json$/.test(file)),
    checkJson,
  );
}

export async function checkTypes(): Promise<void> {
  failIfAny(
    filesLike(/\.(m?ts|m?js|astro)$/).filter((file) => /@ts-(?:nocheck|ignore|expect-error)\b/.test(read(file))),
    'the types are not checked there: mend them instead',
  );
  const results = await Promise.allSettled(
    TYPESCRIPT_PROJECTS.map((project) =>
      runInstalled('typescript', '-p', project, '--runExternalCode', '--pretty', 'false'),
    ),
  );
  const errors = results.flatMap((result) =>
    result.status === 'rejected' ? errorMessage(result.reason).split('\n') : [],
  );
  failIfAny([...new Set(errors)], 'the types do not fit');
}

export function checkRepository(): void {
  failIfAny(
    filesLike(/\.(jar|jad|class|rom)$/i).filter((file) => file !== OUR_GAME),
    `games are not ours to keep here; tests use ${OUR_GAME} and those made from tests/games/*.java`,
  );
  failIfAny(
    files.filter((file) => fs.statSync(inRoot(file)).size > LARGEST_FILE_BYTES && file !== LARGE_LIST),
    'files of more than a megabyte belong into a release (tools/emulator/release-files.ts), not into the repository',
  );
  failIfAny(filesLike(/(^|\/)(\.env.*|.*\.(pem|key|p12)|credentials.*)$/), 'these look like secrets');
}

export function checkDesign(): void {
  const places: string[] = [];
  for (const file of filesLike(/^web\/src\/(?!emulator\/).*\.(css|astro)$/))
    for (const [i, line] of read(file).split('\n').entries())
      if (/border-(\w+-)*radius\s*:(?!\s*0)/.test(line)) places.push(`${file}:${i + 1}`);
  failIfAny(places, 'border-radius is not used (docs/design.md)');
}
