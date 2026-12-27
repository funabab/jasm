import path from 'node:path';
import { EXEMPT_FILES, exemptFiles, isAllowedComment } from '../lib/comment-exceptions.ts';
import { root } from '../lib/paths.ts';

type Position = { line: number; column: number };
type Location = { start: Position; end: Position };
type RuleContext = {
  filename: string;
  sourceCode: { text: string; getAllComments: () => { range: [number, number]; loc: Location }[] };
  report: (problem: { loc: Location; message: string }) => void;
};

const ADVICE = 'No comments: let a name say it, or write the reason into docs/. See "No comments" in AGENTS.md.';
const STALE = `This file has no comments any more, so take it out of ${EXEMPT_FILES}.`;
const FILE_START: Location = { start: { line: 1, column: 0 }, end: { line: 1, column: 0 } };

function reportComments({ filename, sourceCode, report }: RuleContext) {
  const file = path.relative(root, filename);
  const refused = sourceCode
    .getAllComments()
    .filter(({ range, loc }) => !isAllowedComment(file, loc.start.line, sourceCode.text.slice(...range)));
  if (exemptFiles[file] === undefined) for (const { loc } of refused) report({ loc, message: ADVICE });
  else if (!refused.length) report({ loc: FILE_START, message: STALE });
}

export default {
  meta: { name: 'jasm' },
  rules: { 'no-comments': { create: (context: RuleContext) => ({ Program: () => reportComments(context) }) } },
};
