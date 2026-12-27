import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { isString, mapOf } from '../web/src/shared/guards.ts';
import { Args } from './lib/args.ts';
import { inRoot, root } from './lib/paths.ts';
import { readJson } from './library/list.ts';

export type Comment = { line: number; text: string };
type Syntax = {
  line: string | null;
  block: boolean;
  quotes: string;
  regex: boolean;
  docstrings: boolean;
};

const EXEMPT_FILES = 'tools/comments-allowed.json';
const C_LIKE: Syntax = { line: '//', block: true, quotes: '"\'', regex: false, docstrings: false };
const SCRIPT: Syntax = { ...C_LIKE, quotes: '"\'`', regex: true };
const HASH: Syntax = { line: '#', block: false, quotes: '"\'', regex: false, docstrings: false };
const SYNTAX: Record<string, Syntax> = {
  ts: SCRIPT,
  mts: SCRIPT,
  js: SCRIPT,
  mjs: SCRIPT,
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

const REGEX_MAY_FOLLOW =
  /(?:^|[([{,;:=!&|?+\-*%~^<>]|\b(?:return|typeof|case|do|else|in|of|void|delete|throw|await|yield))$/;
const STARTS_A_STATEMENT = /(?:^|[:\n])$/;

function skipQuoted(source: string, start: number, quote: string): number {
  let i = start + quote.length;
  while (i < source.length && !source.startsWith(quote, i)) i += source[i] === '\\' ? 2 : 1;
  return i + quote.length;
}

function skipRegex(source: string, start: number): number {
  let inClass = false;
  let i = start + 1;
  for (; i < source.length && source[i] !== '\n'; i++) {
    const c = source[i];
    if (c === '\\') i++;
    else if (c === '[') inClass = true;
    else if (c === ']') inClass = false;
    else if (c === '/' && !inClass) return i + 1;
  }
  return i;
}

function commentsIn(source: string, syntax: Syntax, firstLine = 1): Comment[] {
  const found: Comment[] = [];
  const templates: number[] = [];
  let line = firstLine;
  let code = '';
  let i = 0;
  const advance = (to: number) => {
    line += source.slice(i, to).split('\n').length - 1;
    i = to;
  };
  const skipTemplateText = (from: number) => {
    let to = from;
    while (to < source.length && source[to] !== '`' && !source.startsWith('${', to)) to += source[to] === '\\' ? 2 : 1;
    if (source.startsWith('${', to)) {
      templates.push(0);
      to++;
    }
    advance(to + 1);
    code = source[i - 1] === '{' ? '{' : 'x';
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
    } else if (c === '`' && syntax.quotes.includes('`')) {
      skipTemplateText(i + 1);
    } else if (syntax.quotes.includes(c)) {
      const quote = syntax.docstrings && source.startsWith(c.repeat(3), i) ? c.repeat(3) : c;
      const lone = quote === "'" && !syntax.regex && !/^'(?:\\.|[^\\'\n])*'/.test(source.slice(i, i + 4000));
      const to = lone ? i + 1 : skipQuoted(source, i, quote);
      if (quote.length === 3 && STARTS_A_STATEMENT.test(code.replace(/[ \t]+$/, '')))
        found.push({ line, text: source.slice(i, to) });
      advance(to);
      code = 'x';
    } else if (c === '/' && syntax.regex && REGEX_MAY_FOLLOW.test(code.trimEnd())) {
      advance(skipRegex(source, i));
      code = 'x';
    } else {
      const depth = templates.at(-1);
      if (depth !== undefined && c === '{') templates[templates.length - 1] = depth + 1;
      if (depth !== undefined && c === '}') {
        if (depth === 0) {
          templates.pop();
          skipTemplateText(i + 1);
          continue;
        }
        templates[templates.length - 1] = depth - 1;
      }
      code = (code + c).slice(-12);
      advance(i + 1);
    }
  }
  return found;
}

function commentsInMarkup(source: string): Comment[] {
  const lineAt = (index: number) => source.slice(0, index).split('\n').length;
  const frontmatter = /^---\n([\s\S]*?)\n---/.exec(source)?.[0] ?? '';
  const markup = source.slice(frontmatter.length);
  return [
    ...commentsIn(frontmatter.slice(4, -4), SCRIPT, 2),
    ...[...markup.matchAll(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm)].map((m) => ({
      line: lineAt(frontmatter.length + m.index + (/^\s*/.exec(m[0])?.[0].length ?? 0)),
      text: m[0].trim(),
    })),
  ];
}

const isLicence = (text: string) => /copyright|\blicen[cs]ed?\b|SPDX/i.test(text);
const isGeneratedNotice = (text: string) => /\b(?:generated|written) by\b.*\b(?:tools|core)\//is.test(text);
const isDirective = (text: string) =>
  /^#!|^\/\/\/ <reference|^\/\*[*\s]*@(?:vite-ignore|__PURE__)|^#\s*(?:noqa|type:|syntax=)/.test(text);
const isTypeInJavaScript = (file: string, text: string) =>
  /\.m?js$/.test(file) && /^\/\*\*[\s*]*@(?:type|typedef|param|returns|template|import|satisfies)\b/.test(text);

export function commentsOf(file: string, source: string): Comment[] {
  const kind = /\.(\w+)$/.exec(file)?.[1] ?? 'sh';
  const syntax = /tsconfig[\w.]*\.json$/.test(file) ? C_LIKE : SYNTAX[kind];
  const all = /\.(?:astro|html)$/.test(file) ? commentsInMarkup(source) : syntax ? commentsIn(source, syntax) : [];
  const printsItsDocstring = kind === 'py' && source.includes('__doc__');
  return all.filter(
    ({ line, text }, n) =>
      !isDirective(text) &&
      !isTypeInJavaScript(file, text) &&
      !isLicence(text) &&
      !(n < 3 && isGeneratedNotice(text)) &&
      !(printsItsDocstring && line < 4),
  );
}

const wanted = new Args().rest;
const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', ...wanted], { cwd: root, encoding: 'utf8' })
  .split('\n')
  .filter(
    (file) =>
      file &&
      fs.existsSync(inRoot(file)) &&
      !/\.(?:md|txt|png|json|woff2|webp|jar|svg|ico|git-blame-ignore-revs)$/.test(file),
  )
  .concat(wanted.length ? [] : ['tsconfig.base.json']);
const exempt = readJson(inRoot(EXEMPT_FILES), mapOf(isString));

let problems = 0;
const report = (message: string) => {
  problems++;
  console.log(message);
};
for (const file of files) {
  const comments = commentsOf(file, fs.readFileSync(inRoot(file), 'utf8'));
  if (exempt[file] === undefined)
    for (const { line, text } of comments) report(`${file}:${line}: ${text.replace(/\s+/g, ' ').slice(0, 160)}`);
  else if (!comments.length) report(`${file}: has no comments any more, so take it out of ${EXEMPT_FILES}`);
}
for (const file of Object.keys(exempt))
  if (!fs.existsSync(inRoot(file))) report(`${file}: is gone, so take it out of ${EXEMPT_FILES}`);
if (problems) console.log(`${problems} comments; AGENTS.md says where what they tell belongs`);
process.exitCode = problems ? 1 : 0;
