// Ruff for the Python in this repository, from the package that `npm install` brings, so that nobody
// has to install it: formats every file, and finds mistakes in it.
//
//   node tools/lib/ruff.ts            says what is wrong
//   node tools/lib/ruff.ts --write    formats the files and mends what it can
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Workspace, PositionEncoding } from '@astral-sh/ruff-wasm-nodejs';
import type { Diagnostic } from '@astral-sh/ruff-wasm-nodejs';
import { must } from './args.ts';
import { isNumber, isText, listOf, recordOf } from '../../web/src/shared/guards.ts';
import type { Is } from '../../web/src/shared/guards.ts';

/** What of its findings is read here. */
type Found = Pick<Diagnostic, 'code' | 'message' | 'start_location' | 'fix'>;
type Fix = NonNullable<Diagnostic['fix']>;
type Edit = Fix['edits'][number];
type Spot = Edit['location'];
const orNull =
  <T>(is: Is<T>): Is<T | null> =>
  (v): v is T | null =>
    v === null || is(v);
const isSpot = recordOf<Spot>({ row: isNumber, column: isNumber }, {});
const isEdit = recordOf<Edit>({ content: orNull(isText), location: isSpot, end_location: isSpot }, {});
const isFix = recordOf<Fix>({ message: orNull(isText), edits: listOf(isEdit) }, {});
const areFound = listOf(
  recordOf<Found>({ code: orNull(isText), message: isText, start_location: isSpot, fix: orNull(isFix) }, {}),
);

const top = path.join(import.meta.dirname, '../..');
const write = process.argv.includes('--write');
const ruff = new Workspace(
  {
    'line-length': 120,
    'target-version': 'py312',
    lint: {
      select: ['E', 'F', 'B', 'I', 'UP', 'S602', 'S605'],
      // Left out: imports after `sys.path` was set, long lines (the formatter sees to those), the name `l`,
      // loop variables nobody uses, zip() without `strict`, and '%d' % x.
      ignore: ['E402', 'E501', 'E741', 'B007', 'B905', 'UP031'],
    },
  },
  PositionEncoding.Utf16,
);
/** What it may mend by itself: how imports stand, and those nobody uses. Its other repairs may change what a script does. */
const SAFE = /^(I|E401|F401)/;
const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '*.py'], { cwd: top, encoding: 'utf8' });

/** What Ruff finds in a text. */
function check(text: string): Found[] {
  const all: unknown = ruff.check(text);
  if (!areFound(all)) throw new Error('Ruff answers in another shape than this script knows');
  return all;
}
/** The text with the safe fixes made, the last one first so that places stay right. */
function mended(text: string) {
  const starts = [0];
  for (const m of text.matchAll(/\n/g)) starts.push(m.index + 1);
  const at = ({ row, column }: Spot) => must(starts[row - 1], `line ${row}`) + column - 1;
  const edits = check(text)
    .filter((d) => d.code !== null && SAFE.test(d.code))
    .flatMap((d) => d.fix?.edits ?? [])
    .map((e) => ({ from: at(e.location), to: at(e.end_location), with: e.content ?? '' }))
    .sort((a, b) => b.from - a.from || b.to - a.to);
  let before = Infinity;
  for (const e of edits) {
    if (e.to > before) continue; // two fixes for one place: the other comes in the next round
    text = text.slice(0, e.from) + e.with + text.slice(e.to);
    before = e.from;
  }
  return text;
}

let bad = 0;
for (const f of files.split('\n').filter((f) => f && fs.existsSync(path.join(top, f)))) {
  const file = path.join(top, f);
  const was = fs.readFileSync(file, 'utf8');
  let text = was;
  if (write) {
    for (let round = 0, old = ''; round < 9 && old !== text; round++) {
      old = text;
      text = mended(text);
    }
    text = ruff.format(text);
    if (text !== was) fs.writeFileSync(file, text);
  } else if (ruff.format(text) !== text) {
    bad++;
    console.log(`${f}: not formatted`);
  }
  for (const d of check(text)) {
    bad++;
    console.log(`${f}:${d.start_location.row}: ${d.code} ${d.message}`);
  }
}
if (bad) console.log(write ? `${bad} left to mend by hand` : 'npm run format mends what can be mended by itself');
process.exit(bad ? 1 : 0);
