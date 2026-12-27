import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { Args } from './lib/args.ts';
import { EXEMPT_FILES, exemptFiles, isAllowedComment, staleExemptions } from './lib/comment-exceptions.ts';
import { inRoot, root } from './lib/paths.ts';

type Comment = { line: number; text: string };
type Syntax = {
  line: string | null;
  block: boolean;
  quotes: string;
  docstrings: boolean;
};

const C_LIKE: Syntax = { line: '//', block: true, quotes: '"\'', docstrings: false };
const HASH: Syntax = { line: '#', block: false, quotes: '"\'', docstrings: false };
const SYNTAX: Record<string, Syntax> = {
  jsonc: C_LIKE,
  css: { ...C_LIKE, line: null },
  blood: C_LIKE,
  java: C_LIKE,
  m: C_LIKE,
  swift: C_LIKE,
  py: { ...HASH, docstrings: true },
  sh: HASH,
  yml: HASH,
  api: { ...HASH, quotes: '' },
};

const STARTS_A_STATEMENT = /(?:^|[:\n])$/;

function skipQuoted(source: string, start: number, quote: string): number {
  let i = start + quote.length;
  while (i < source.length && !source.startsWith(quote, i)) i += source[i] === '\\' ? 2 : 1;
  return i + quote.length;
}

function commentsIn(source: string, syntax: Syntax, firstLine = 1): Comment[] {
  const found: Comment[] = [];
  let line = firstLine;
  let code = '';
  let i = 0;
  const advance = (to: number) => {
    line += source.slice(i, to).split('\n').length - 1;
    i = to;
  };
  while (i < source.length) {
    const c = source[i] ?? '';
    const afterSpace = i === 0 || /[\s;(]/.test(source[i - 1] ?? '');
    if (syntax.line !== null && source.startsWith(syntax.line, i) && (syntax.line === '//' || afterSpace)) {
      const end = source.indexOf('\n', i);
      const to = end < 0 ? source.length : end;
      found.push({ line, text: source.slice(i, to) });
      advance(to);
    } else if (syntax.block && source.startsWith('/*', i)) {
      const end = source.indexOf('*/', i + 2);
      const to = end < 0 ? source.length : end + 2;
      found.push({ line, text: source.slice(i, to) });
      advance(to);
    } else if (syntax.quotes.includes(c)) {
      const quote = syntax.docstrings && source.startsWith(c.repeat(3), i) ? c.repeat(3) : c;
      const lone = quote === "'" && !/^'(?:\\.|[^\\'\n])*'/.test(source.slice(i, i + 4000));
      const to = lone ? i + 1 : skipQuoted(source, i, quote);
      if (quote.length === 3 && STARTS_A_STATEMENT.test(code.replace(/[ \t]+$/, '')))
        found.push({ line, text: source.slice(i, to) });
      advance(to);
      code = 'x';
    } else {
      code = (code + c).slice(-12);
      advance(i + 1);
    }
  }
  return found;
}

function commentsInMarkup(source: string): Comment[] {
  return [...source.matchAll(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\//g)].map(({ 0: text, index }) => ({
    line: source.slice(0, index).split('\n').length,
    text,
  }));
}

function commentsOf(file: string, source: string): Comment[] {
  const kind = /\.(\w+)$/.exec(file)?.[1] ?? 'sh';
  const syntax = /tsconfig[\w.]*\.json$/.test(file) ? C_LIKE : SYNTAX[kind];
  const all = /\.(?:astro|html)$/.test(file) ? commentsInMarkup(source) : syntax ? commentsIn(source, syntax) : [];
  const printsItsDocstring = kind === 'py' && source.includes('__doc__');
  return all.filter(({ line, text }) => !isAllowedComment(file, line, text) && !(printsItsDocstring && line < 4));
}

const wanted = new Args().rest;
const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', ...wanted], { cwd: root, encoding: 'utf8' })
  .split('\n')
  .filter(
    (file) =>
      file &&
      fs.existsSync(inRoot(file)) &&
      !/\.(?:[cm]?[tj]s|md|txt|png|json|woff2|webp|jar|svg|ico|git-blame-ignore-revs)$/.test(file),
  )
  .concat(wanted.length ? [] : ['tsconfig.base.json']);

let problems = 0;
const report = (message: string) => {
  problems++;
  console.log(message);
};
for (const file of files) {
  const comments = commentsOf(file, fs.readFileSync(inRoot(file), 'utf8'));
  if (exemptFiles[file] === undefined)
    for (const { line, text } of comments) report(`${file}:${line}: ${text.replace(/\s+/g, ' ').slice(0, 160)}`);
  else if (!comments.length) report(`${file}: has no comments any more, so take it out of ${EXEMPT_FILES}`);
}
for (const file of staleExemptions()) report(`${file}: is gone, so take it out of ${EXEMPT_FILES}`);
if (problems) console.log(`${problems} comments; AGENTS.md says where what they tell belongs`);
process.exitCode = problems ? 1 : 0;
