import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { Workspace, PositionEncoding } from '@astral-sh/ruff-wasm-nodejs';
import type { Diagnostic } from '@astral-sh/ruff-wasm-nodejs';
import { Args, must } from './args.ts';
import { inRoot, root } from './paths.ts';
import { isNumber, isString, listOf, recordOf } from '../../web/src/shared/guards.ts';
import type { Guard } from '../../web/src/shared/guards.ts';

type Finding = Pick<Diagnostic, 'code' | 'message' | 'start_location' | 'fix'>;
type Fix = NonNullable<Diagnostic['fix']>;
type Edit = Fix['edits'][number];
type Place = Edit['location'];

const USAGE = `usage: node tools/lib/ruff.ts [--write]
Says which Python files of the repository are not laid out, and what Ruff finds in them.
--write lays them out, sorts the imports and removes those nobody uses.`;
const RULES = ['E', 'F', 'B', 'I', 'UP', 'S602', 'S605'];
const LEFT_OUT = {
  importsAfterCode: 'E402',
  longLines: 'E501',
  shortNames: 'E741',
  unusedLoopVariables: 'B007',
  zipWithoutStrict: 'B905',
  percentFormatting: 'UP031',
};
const SAFE_FIXES = /^(I|E401|F401)/;
const MOST_ROUNDS = 9;

const orNull =
  <T>(is: Guard<T>): Guard<T | null> =>
  (v): v is T | null =>
    v === null || is(v);
const isPlace = recordOf<Place>({ row: isNumber, column: isNumber }, {});
const isEdit = recordOf<Edit>({ content: orNull(isString), location: isPlace, end_location: isPlace }, {});
const isFix = recordOf<Fix>({ message: orNull(isString), edits: listOf(isEdit) }, {});
const areFindings = listOf(
  recordOf<Finding>({ code: orNull(isString), message: isString, start_location: isPlace, fix: orNull(isFix) }, {}),
);

const args = new Args(USAGE);
const mends = args.has('--write');
args.expectRest(0);
const ruff = new Workspace(
  {
    'line-length': 120,
    'target-version': 'py312',
    lint: { select: RULES, ignore: Object.values(LEFT_OUT) },
  },
  PositionEncoding.Utf16,
);

function listPythonFiles(): string[] {
  const command = ['ls-files', '-co', '--exclude-standard', '*.py'];
  const names = execFileSync('git', command, { cwd: root, encoding: 'utf8' }).split('\n');
  return names.filter((name) => name && fs.existsSync(inRoot(name)));
}

function check(text: string): Finding[] {
  const findings: unknown = ruff.check(text);
  if (!areFindings(findings)) throw new Error('Ruff answers in another shape than this script knows');
  return findings;
}

function makeSafeFixes(text: string): string {
  const lineStarts = [0, ...[...text.matchAll(/\n/g)].map(({ index }) => index + 1)];
  const offsetOf = ({ row, column }: Place) => must(lineStarts[row - 1], `line ${row}`) + column - 1;
  const lastFirst = check(text)
    .filter(({ code }) => code !== null && SAFE_FIXES.test(code))
    .flatMap(({ fix }) => fix?.edits ?? [])
    .map((edit) => ({ from: offsetOf(edit.location), to: offsetOf(edit.end_location), content: edit.content ?? '' }))
    .sort((a, b) => b.from - a.from || b.to - a.to);
  let fixed = text;
  let changedFrom = Infinity;
  for (const { from, to, content } of lastFirst) {
    const overlapsAnother = to > changedFrom;
    if (overlapsAnother) continue;
    fixed = fixed.slice(0, from) + content + fixed.slice(to);
    changedFrom = from;
  }
  return fixed;
}

function mend(text: string): string {
  let mended = text;
  for (let round = 0; round < MOST_ROUNDS; round++) {
    const before = mended;
    mended = makeSafeFixes(before);
    if (mended === before) break;
  }
  return ruff.format(mended);
}

let problems = 0;
const report = (problem: string) => {
  problems++;
  console.log(problem);
};
for (const name of listPythonFiles()) {
  const file = inRoot(name);
  const text = fs.readFileSync(file, 'utf8');
  const syntaxErrors = check(text).filter(({ code }) => code === null || code === 'invalid-syntax');
  if (syntaxErrors.length) {
    for (const { start_location, message } of syntaxErrors) report(`${name}:${start_location.row}: ${message}`);
    continue;
  }
  const wanted = mends ? mend(text) : ruff.format(text);
  if (wanted !== text) {
    if (mends) fs.writeFileSync(file, wanted);
    else report(`${name}: not formatted`);
  }
  for (const { start_location, code, message } of check(mends ? wanted : text))
    report(`${name}:${start_location.row}: ${code} ${message}`);
}
if (problems)
  console.log(mends ? `${problems} left to mend by hand` : 'npm run format mends what can be mended by itself');
process.exit(problems ? 1 : 0);
