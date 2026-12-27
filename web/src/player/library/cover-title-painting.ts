import { FACES, LETTER_GAP, textWidth } from './cover-fonts.ts';
import type { Face } from './cover-fonts.ts';
import { gapBefore } from './cover-title-layout.ts';
import type { TitleLayout } from './cover-title-layout.ts';
import type { Box, CoverPainter } from './cover-painter.ts';

export interface LetterStyle {
  fill: string;
  shade: string;
  shadeDepth: number;
  outline?: string | null;
  isSlanted?: boolean;
  lowerHalfFill?: string | null;
}
export interface TitleColours {
  small: string;
  rule: string;
  everyOtherLine: string | null;
}

const SLANT = 0.25;
const UPPER_HALF = 0.45;
const ROOM_FOR_RULES = 8;
const WORDS_WITHOUT_INITIAL = ['THE', 'OF', 'A', 'AN', 'AND', 'IN', 'ON'];
const INITIALS_FACE = FACES[2];

export function paintText(
  painter: CoverPainter,
  text: string,
  x: number,
  y: number,
  scale: number,
  face: Face,
  style: LetterStyle,
): void {
  const textHeight = face.height * scale;
  const slant = style.isSlanted ? SLANT : 0;
  const { fill, lowerHalfFill, outline, shade, shadeDepth } = style;

  const paintLayer = (offset: number, colourOfRow: (row: number) => string, grow: 0 | 1) => {
    let glyphLeft = x + offset;
    for (const letter of text) {
      const glyph = face.glyphs[letter] ?? face.glyphs[' '];
      glyph.forEach((glyphRow, j) => {
        const strokes = [...glyphRow.matchAll(/#+/g)];
        for (let r = 0; r < scale; r++) {
          const row = j * scale + r;
          const shift = Math.floor((textHeight - 1 - row) * slant);
          const growUp = r === 0 ? grow : 0;
          const growDown = r === scale - 1 ? grow : 0;
          for (const { index, 0: stroke } of strokes)
            painter.rect(
              glyphLeft + index * scale + shift - grow,
              y + row + offset - growUp,
              stroke.length * scale + 2 * grow,
              1 + growDown + growUp,
              colourOfRow(row),
            );
        }
      });
      glyphLeft += (glyph[0].length + LETTER_GAP) * scale;
    }
  };

  if (outline) paintLayer(0, () => outline, 1);
  for (let depth = shadeDepth; depth > 0; depth--) paintLayer(depth, () => shade, 0);
  paintLayer(0, (row) => (lowerHalfFill && row >= textHeight * UPPER_HALF ? lowerHalfFill : fill), 0);
}

function paintRulesBeside(painter: CoverPainter, box: Box, left: number, right: number, y: number, colour: string) {
  const boxRight = box.x + box.w;
  if (left - box.x > ROOM_FOR_RULES) {
    painter.rect(box.x + 2, y, left - box.x - 2, 1, colour);
    painter.rect(box.x + 2, y + 2, left - box.x - 6, 1, colour);
  }
  if (boxRight - right > ROOM_FOR_RULES) {
    painter.rect(right, y, boxRight - right - 2, 1, colour);
    painter.rect(right + 4, y + 2, boxRight - right - 6, 1, colour);
  }
}

export function paintTitle(
  painter: CoverPainter,
  layout: TitleLayout,
  box: Box,
  style: LetterStyle,
  colours: TitleColours,
): { top: number; bottom: number } {
  const { face, bigScale, smallScale, rows, besideLastRow, height } = layout;
  const smallStyle: LetterStyle = {
    ...style,
    fill: colours.small,
    shadeDepth: Math.min(1, style.shadeDepth),
    isSlanted: false,
    lowerHalfFill: null,
  };
  const top = Math.round(box.y + (box.h - height) / 2);
  let y = top;
  rows.forEach((row, i) => {
    const scale = row.isSmall ? smallScale : bigScale;
    const beside = i === rows.length - 1 ? besideLastRow : null;
    const textEnd = textWidth(face, row.text) * scale;
    const width = textEnd + (beside ? bigScale * 2 + textWidth(face, beside.text) * smallScale : 0);
    const x = Math.round(box.x + (box.w - width) / 2);
    y += gapBefore(rows, i, layout);
    const bigStyle = i % 2 && colours.everyOtherLine ? { ...style, fill: colours.everyOtherLine } : style;
    paintText(painter, row.text, x, y, scale, face, row.isSmall ? smallStyle : bigStyle);
    if (row.isSmall)
      paintRulesBeside(painter, box, x - 4, x + width + 3, y + Math.round((face.height * scale) / 2), colours.rule);
    if (beside) paintText(painter, beside.text, x + textEnd + bigScale * 2, y, smallScale, face, smallStyle);
    y += face.height * scale;
  });
  return { top, bottom: y };
}

export function paintInitials(
  painter: CoverPainter,
  title: string,
  ground: string,
  { fill, shade }: Pick<LetterStyle, 'fill' | 'shade'>,
): void {
  const face = INITIALS_FACE;
  const room: Box = { x: 5, y: 5, w: painter.width - 10, h: painter.height - 10 };
  const largestScale = (text: string) =>
    Math.floor(Math.min((room.w - 1) / textWidth(face, text), (room.h - 1) / face.height));
  const [first = 'G', second = ''] = title
    .split(/[^A-Z0-9]+/)
    .filter((word) => word && !WORDS_WITHOUT_INITIAL.includes(word));
  let initials = first.charAt(0) + second.charAt(0);
  if (initials.length > 1 && largestScale(initials) < 2) initials = initials.charAt(0);
  const scale = Math.max(1, largestScale(initials));
  const width = textWidth(face, initials) * scale;
  const height = face.height * scale;
  const x = Math.round(room.x + (room.w - width) / 2);
  const y = Math.round(room.y + (room.h - height) / 2);
  painter.rect(x - 2, y - 2, width + 4, height + 4, ground);
  paintText(painter, initials, x, y, scale, face, { fill, shade, shadeDepth: scale > 1 ? 1 : 0 });
}
