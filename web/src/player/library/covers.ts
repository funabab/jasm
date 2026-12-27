import { turnedSize } from '../../emulator/player/rotation.ts';
import type { Pair, Turn } from '../../emulator/player/rotation.ts';
import { paintDesign } from './cover-designs.ts';
import type { DesignName, Enamel } from './cover-designs.ts';
import { CoverPainter } from './cover-painter.ts';
import type { Box } from './cover-painter.ts';
import { layOutTitle, lettersIn, toCoverLetters } from './cover-title-layout.ts';
import { paintInitials, paintTitle } from './cover-title-painting.ts';
import type { LetterStyle } from './cover-title-painting.ts';

export interface CoverSubject {
  title?: string;
  maker?: string;
  screen?: string;
  turn?: Turn;
}
type NonEmpty<T> = [T, ...T[]];

const enamel = (ground: string, light: string, trim: string, letters: string, shade: string): Enamel => ({
  ground,
  light,
  trim,
  letters,
  shade,
});
const ENAMELS: NonEmpty<Enamel> = [
  enamel('#2c2c2c', '#404040', '#b2b2b2', '#ececec', '#0c0c0c'),
  enamel('#585858', '#747474', '#b2b2b2', '#ececec', '#0c0c0c'),
  enamel('#2c2c2c', '#404040', '#be5c56', '#ececec', '#0c0c0c'),
  enamel('#404040', '#747474', '#d0d0d0', '#ececec', '#0c0c0c'),
  enamel('#0c0c0c', '#2c2c2c', '#747474', '#d0d0d0', '#0c0c0c'),
  enamel('#747474', '#929292', '#2c2c2c', '#0c0c0c', '#585858'),
  enamel('#404040', '#2c2c2c', '#d0d0d0', '#ececec', '#0c0c0c'),
  enamel('#2c2c2c', '#0c0c0c', '#be5c56', '#d0d0d0', '#0c0c0c'),
  enamel('#2c2c2c', '#0c0c0c', '#d0d0d0', '#ececec', '#0c0c0c'),
  enamel('#404040', '#2c2c2c', '#b2b2b2', '#ececec', '#0c0c0c'),
];
const DESIGNS_FOR_SHORT_TITLES: NonEmpty<DesignName> = [
  'rays',
  'sunrise',
  'sash',
  'roundel',
  'ribbon',
  'bands',
  'chequer',
  'panel',
  'moon',
  'arrow',
  'waves',
  'sunrise',
];
const DESIGNS_FOR_LONG_TITLES: NonEmpty<DesignName> = [
  'rays',
  'rays',
  'sash',
  'moon',
  'bands',
  'bands',
  'chequer',
  'panel',
  'moon',
  'panel',
  'waves',
  'chequer',
];
const LONGEST_SHORT_TITLE = 12;

const COVER_AREA = 32400;
const MAX_COVER_WIDTH = 224;
const MAX_COVER_HEIGHT = 200;

const pick = <T>(choices: NonEmpty<T>, number: number): T => choices[number % choices.length] ?? choices[0];

function hashText(text: string): number {
  let hash = 2166136261;
  for (const letter of text) hash = Math.imul(hash ^ letter.charCodeAt(0), 16777619);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0x5bd1e995);
  hash ^= hash >>> 15;
  return hash >>> 0;
}

function seededRandom(seed: number): () => number {
  let state = seed;
  return () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
}

function paintOrnaments(
  painter: CoverPainter,
  kind: number,
  { x, w }: Box,
  y: number,
  room: number,
  { letters, trim }: Enamel,
) {
  const left = x + 4;
  const right = x + w - 4;
  if (kind === 0) {
    const middle = Math.round(painter.width / 2);
    const ruleLength = Math.round(w / 2) - 26;
    painter.rowOfStars(middle, y, room > 30 ? 3 : 1, letters, trim);
    painter.rect(left, y, ruleLength, 1, trim);
    painter.rect(middle + 22, y, ruleLength, 1, trim);
  } else if (kind === 1) painter.rowOfDiamonds(left, right, y, trim);
  else painter.rowOfChevrons(left, right, y - 2, trim);
}

export function paintCover(game: CoverSubject, canvas: HTMLCanvasElement, width: number, height: number): DesignName {
  const name = game.title ?? '';
  const hash = hashText(`${name}/${game.maker || ''}`);
  const colours = pick(ENAMELS, hash >>> 3);
  const { ground, trim, letters, shade } = colours;
  const lettered = toCoverLetters(name);
  const title = /[^-: ]/.test(lettered) ? lettered : 'GAME';
  const isShort = lettersIn(title) <= LONGEST_SHORT_TITLE;
  const design = pick(isShort ? DESIGNS_FOR_SHORT_TITLES : DESIGNS_FOR_LONG_TITLES, hash >>> 9);
  const preferredFaceIndex = (hash >>> 19) % 3;

  const painter = new CoverPainter(canvas, width, height);
  painter.rect(0, 0, width, height, ground);
  const { titleBox, leavesRoomForOrnaments } = paintDesign(design, {
    painter,
    enamel: colours,
    title,
    random: seededRandom(hash),
    scoreOfTitleIn: ({ w, h }) => layOutTitle(title, w, h, preferredFaceIndex)?.score ?? null,
  });

  const shadeDepth = (hash >>> 15) % 3;
  const margin = 2 + shadeDepth;
  const layout = layOutTitle(title, titleBox.w - margin, titleBox.h - margin, preferredFaceIndex);
  if (!layout) {
    paintInitials(painter, title, ground, { fill: letters, shade });
    return design;
  }
  const style: LetterStyle = {
    fill: design === 'ribbon' ? shade : letters,
    shade,
    outline: (hash >>> 13) % 3 === 0 ? shade : null,
    shadeDepth,
    isSlanted: (hash >>> 17) % 6 === 0,
    lowerHalfFill: (hash >>> 21) % 4 === 0 ? trim : null,
  };
  const { top, bottom } = paintTitle(painter, layout, titleBox, style, {
    small: design === 'ribbon' || design === 'arrow' ? letters : trim,
    rule: trim,
    everyOtherLine: (hash >>> 23) % 3 === 0 ? trim : null,
  });
  if (leavesRoomForOrnaments) {
    const kind = (hash >>> 25) % 3;
    const roomAbove = top - titleBox.y;
    const roomBelow = titleBox.y + titleBox.h - bottom;
    for (const [room, middle] of [
      [roomAbove, titleBox.y + roomAbove / 2],
      [roomBelow, bottom + roomBelow / 2],
    ] as const)
      if (room >= 12) paintOrnaments(painter, kind, titleBox, Math.round(middle), room, colours);
  }
  return design;
}

export function coverSize({ screen, turn = '' }: CoverSubject): Pair {
  const [screenWidth = 240, screenHeight = 320] = (screen || '240x320').split('x').map(Number);
  const [shownWidth, shownHeight] = turnedSize(turn, screenWidth, screenHeight);
  const ratio = shownWidth / shownHeight;
  const width = Math.sqrt(COVER_AREA * ratio);
  const height = Math.sqrt(COVER_AREA / ratio);
  const scale = Math.min(1, MAX_COVER_HEIGHT / height, MAX_COVER_WIDTH / width);
  return [Math.round(width * scale), Math.round(height * scale)];
}
