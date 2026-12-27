// Ruff for the Python in this repository, from the package that `npm install` brings, so that nobody
// has to install it: formats every file, and finds mistakes in it.
//
//   node tools/ruff.mjs            says what is wrong
//   node tools/ruff.mjs --write    formats the files and mends what it can
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Workspace, PositionEncoding } from '@astral-sh/ruff-wasm-nodejs';

const top = path.join(import.meta.dirname, '..');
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

/** The text with the safe fixes made, the last one first so that places stay right. */
function mended(text) {
  const starts = [0];
  for (const m of text.matchAll(/\n/g)) starts.push(m.index + 1);
  const at = ({ row, column }) => starts[row - 1] + column - 1;
  const edits = ruff
    .check(text)
    .filter((d) => SAFE.test(d.code))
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
  for (const d of ruff.check(text)) {
    bad++;
    console.log(`${f}:${d.start_location.row}: ${d.code} ${d.message}`);
  }
}
if (bad) console.log(write ? `${bad} left to mend by hand` : 'npm run format mends what can be mended by itself');
process.exit(bad ? 1 : 0);
