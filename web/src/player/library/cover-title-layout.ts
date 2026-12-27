import { FACES, textWidth } from './cover-fonts.ts';
import type { Face } from './cover-fonts.ts';

interface Run {
  isSmall: boolean;
  words: string[];
  isClosed?: boolean;
}
export interface TitleLine {
  text: string;
  isSmall: boolean;
}
interface Candidate {
  lines: TitleLine[];
  setsSmallWordsBig?: boolean;
  cutsAWord?: boolean;
}
export interface TitleLayout {
  score: number;
  face: Face;
  bigScale: number;
  smallScale: number;
  rows: TitleLine[];
  besideLastRow: TitleLine | null;
  height: number;
  gapBetweenBig: number;
  gapAroundSmall: number;
}

const SMALL_WORDS = new Set(
  'OF THE A AN AND & IN ON TO FOR VS VS. DE LA LE DU DER DIE DAS AT BY OR VOL. VOL PART EP. II III IV VI GT HD M. MR. DR. ST. JR.'.split(
    ' ',
  ),
);
const SMALL_PATTERNS = [/^\d{1,2}$/, /^\d+D$/, /^\d+\.\d+$/, /^[A-Z]\.?$/];
const SHORTEST_WORD_TO_CUT = 8;
const LONGEST_WORD_BESIDE = 6;

const isSmallWord = (word: string) => SMALL_WORDS.has(word) || SMALL_PATTERNS.some((pattern) => pattern.test(word));

export const toCoverLetters = (title: string): string =>
  title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[’`]/g, "'")
    .replace(/[^A-Z0-9 .\-&':!?,()+]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

function splitIntoRuns(title: string): Run[] {
  const runs: Run[] = [];
  for (const part of title.split(' ')) {
    if (!part) continue;
    let last = runs.at(-1);
    if (part === '-' || part === ':') {
      if (last) last.isClosed = true;
      continue;
    }
    const closesRun = /[:-]$/.test(part) && part.length > 1;
    const word = closesRun ? part.slice(0, -1) : part;
    const isSmall = isSmallWord(word);
    if (last && last.isSmall === isSmall && !last.isClosed) last.words.push(word);
    else runs.push((last = { isSmall, words: [word] }));
    if (closesRun) last.isClosed = true;
  }
  return runs.every((run) => run.isSmall) ? [{ isSmall: false, words: runs.flatMap((run) => run.words) }] : runs;
}

export const lettersIn = (title: string): number =>
  splitIntoRuns(title)
    .flatMap((run) => run.words)
    .join(' ').length;

function cutWord(word: string): [string, string] {
  let bestCut = 0;
  let leastPenalty = Infinity;
  const isVowel = (i: number) => 'AEIOUY'.includes(word.charAt(i));
  for (let cut = 3; cut <= word.length - 3; cut++) {
    const penalty = Math.abs(cut - word.length / 2) + (isVowel(cut) ? 1.5 : 0) + (isVowel(cut + 1) ? 0 : 1);
    if (penalty < leastPenalty) {
      leastPenalty = penalty;
      bestCut = cut;
    }
  }
  return [word.slice(0, bestCut), word.slice(bestCut)];
}

const smallLine = (run: Run): TitleLine => ({ text: run.words.join(' '), isSmall: true });
const bigLine = (text: string): TitleLine => ({ text, isSmall: false });

function wrapWords(words: string[], longestLine: number): TitleLine[] {
  const lines: TitleLine[] = [];
  let line = '';
  for (const word of words) {
    if (line && line.length + 1 + word.length > longestLine) {
      lines.push(bigLine(line));
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(bigLine(line));
  return lines;
}

function candidatesFor(title: string): Candidate[] {
  const runs = splitIntoRuns(title);
  const bigWords = runs.filter((run) => !run.isSmall).flatMap((run) => run.words);
  const longestWord = Math.max(...bigWords.map((word) => word.length));
  const longestUsefulLine = bigWords.join(' ').length + 6;
  const hasSmallWords = runs.some((run) => run.isSmall);
  const candidates = new Map<string, Candidate>();

  const addEveryWrapping = (parts: Run[], shortestLine: number, setsSmallWordsBig: boolean) => {
    for (let longestLine = shortestLine; longestLine <= longestUsefulLine; longestLine++) {
      const lines = parts.flatMap((run) => (run.isSmall ? smallLine(run) : wrapWords(run.words, longestLine)));
      const key = JSON.stringify(lines);
      if (!candidates.has(key)) candidates.set(key, { lines, setsSmallWordsBig });
      if (lines.filter((line) => !line.isSmall).length === 1) break;
    }
  };
  addEveryWrapping(runs, longestWord, false);
  const allWordsBig = title.split(' ').filter((word) => word && word !== '-');
  addEveryWrapping([{ isSmall: false, words: allWordsBig }], 1, hasSmallWords);

  const [onlyWord] = bigWords;
  if (onlyWord && bigWords.length === 1 && longestWord >= SHORTEST_WORD_TO_CUT) {
    const lines = runs.flatMap((run) => (run.isSmall ? smallLine(run) : cutWord(onlyWord).map(bigLine)));
    candidates.set('cut', { lines, cutsAWord: true });
  }
  return [...candidates.values()];
}

export const gapBefore = (
  rows: TitleLine[],
  i: number,
  { gapBetweenBig, gapAroundSmall }: Pick<TitleLayout, 'gapBetweenBig' | 'gapAroundSmall'>,
): number => {
  if (!i) return 0;
  return rows[i]?.isSmall || rows[i - 1]?.isSmall ? gapAroundSmall : gapBetweenBig;
};

function largestThatFits(
  rows: TitleLine[],
  besideLastRow: TitleLine | null,
  face: Face,
  width: number,
  height: number,
): TitleLayout | null {
  for (let bigScale = Math.floor(height / face.height); bigScale >= 1; bigScale--) {
    const smallScale = Math.max(1, Math.round(bigScale * 0.5));
    const gaps = { gapBetweenBig: Math.max(2, bigScale * 2), gapAroundSmall: Math.max(3, smallScale * 3) };
    let usedHeight = 0;
    let usedWidth = 0;
    let ink = 0;
    rows.forEach((row, i) => {
      const scale = row.isSmall ? smallScale : bigScale;
      let rowWidth = textWidth(face, row.text) * scale;
      ink += rowWidth * face.height * scale;
      usedHeight += face.height * scale + gapBefore(rows, i, gaps);
      if (besideLastRow && i === rows.length - 1)
        rowWidth += bigScale * 2 + textWidth(face, besideLastRow.text) * smallScale;
      usedWidth = Math.max(usedWidth, rowWidth);
    });
    if (usedWidth <= width && usedHeight <= height)
      return {
        score: ink / (width * height),
        face,
        bigScale,
        smallScale,
        rows,
        besideLastRow,
        height: usedHeight,
        ...gaps,
      };
  }
  return null;
}

export function layOutTitle(
  title: string,
  width: number,
  height: number,
  preferredFaceIndex: number,
): TitleLayout | null {
  let best: TitleLayout | null = null;
  for (const { lines, setsSmallWordsBig, cutsAWord } of candidatesFor(title)) {
    const last = lines.at(-1);
    const lastGoesBeside = last?.isSmall && lines.at(-2)?.isSmall === false && last.text.length <= LONGEST_WORD_BESIDE;
    for (const [faceIndex, face] of FACES.entries())
      for (const beside of lastGoesBeside ? [null, last] : [null]) {
        const layout = largestThatFits(beside ? lines.slice(0, -1) : lines, beside, face, width, height);
        if (!layout) continue;
        layout.score =
          layout.score *
          (faceIndex === preferredFaceIndex ? 1.4 : 1) *
          (cutsAWord ? 0.7 : 1) *
          (setsSmallWordsBig ? 0.62 : 1) *
          (beside ? 1.06 : 1);
        if (!best || layout.score > best.score) best = layout;
      }
  }
  return best;
}
