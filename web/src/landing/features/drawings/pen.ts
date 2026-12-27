import { bayerThreshold } from '../../../shared/bayer.ts';

type PaintSquare = (x: number, y: number, column: number, row: number) => void;
type Fill = string | PaintSquare;
interface Body {
  centreX: number;
  centreY: number;
  halfWidth: number;
  halfHeight: number;
  corner: number;
  brightness?: number;
  darkeningPerRow?: number;
}
export interface Pen {
  paint(x: number, y: number, colour: string): void;
  paintGrey(x: number, y: number, brightness: number): void;
  paintLight(x: number, y: number, brightness: number): void;
  paintPressed(x: number, y: number): void;
  box(x: number, y: number, width: number, height: number, fill: Fill): void;
  body(body: Body): void;
  text(text: string, x: number, y: number, colour: string, dotSize: number): void;
}
export interface FeatureDrawing {
  steps: number;
  draw(pen: Pen, step: number): void;
}

export const COLUMNS = 120;
export const ROWS = 72;
export const AT_REST = -1;

export const DARK = '#1b1b1b';
export const LIT_RIM = '#5e5e5e';
export const SHADED_RIM = '#262626';
export const SIGN = '#c8c8c8';
export const BRIGHT = '#e6e6e6';
export const RED = '#be5c56';
export const DARK_RED = '#5e2c29';
const BODY_GREYS = ['#1f1f1f', '#2f2f2f', '#3d3d3d', '#4c4c4c', '#5e5e5e'];
const LIGHT_GREYS = ['#161616', '#303030', '#565656', '#868686', '#b4b4b4'];

const GLYPH_COLUMNS = 3;
const GLYPHS: Record<string, string> = {
  0: '111101101101111',
  1: '010110010010111',
  2: '111001111100111',
  3: '111001111001111',
  4: '101101111001001',
  6: '111100111101111',
  7: '111001010010010',
  8: '111101111101111',
  J: '001001001101111',
  A: '010101111101101',
  R: '110101110101101',
};

const { abs, floor, hypot, max, min, round } = Math;

export const clamp = (value: number, least = 0, most = 1): number => min(most, max(least, value));
export const easeOut = (share: number): number => 1 - (1 - clamp(share)) ** 3;

const distanceToRoundedBox = (x: number, y: number, body: Body) => {
  const dx = abs(x - body.centreX) - body.halfWidth + body.corner;
  const dy = abs(y - body.centreY) - body.halfHeight + body.corner;
  return hypot(max(dx, 0), max(dy, 0)) + min(max(dx, dy), 0) - body.corner;
};

export function createPen(context: CanvasRenderingContext2D): Pen {
  const paint = (x: number, y: number, colour: string) => {
    context.fillStyle = colour;
    context.fillRect(x, y, 1, 1);
  };
  const paintTone = (x: number, y: number, brightness: number, tones: readonly string[]) => {
    const level = clamp(brightness, 0, 3.99);
    const step = floor(level);
    paint(x, y, tones[level - step > bayerThreshold(x, y) ? step + 1 : step]!);
  };
  const paintGrey = (x: number, y: number, brightness: number) => paintTone(x, y, brightness, BODY_GREYS);
  const paintLight = (x: number, y: number, brightness: number) => paintTone(x, y, brightness, LIGHT_GREYS);
  const paintPressed = (x: number, y: number) => paint(x, y, (x + y) & 1 ? DARK_RED : RED);

  const box = (x: number, y: number, width: number, height: number, fill: Fill) => {
    const left = round(x);
    const top = round(y);
    const paintSquare: PaintSquare = typeof fill === 'string' ? (i, j) => paint(i, j, fill) : fill;
    for (let j = top; j < top + height; j++)
      for (let i = left; i < left + width; i++) paintSquare(i, j, i - left, j - top);
  };

  const drawBody = (body: Body) => {
    const { centreX, centreY, halfWidth, halfHeight, brightness = 2.4, darkeningPerRow = 0.034 } = body;
    for (let y = floor(centreY - halfHeight); y <= centreY + halfHeight; y++)
      for (let x = floor(centreX - halfWidth); x <= centreX + halfWidth; x++) {
        const distance = distanceToRoundedBox(x, y, body);
        if (distance > 0) continue;
        if (distance > -1.1) paint(x, y, y < centreY ? LIT_RIM : SHADED_RIM);
        else paintGrey(x, y, brightness - (y - centreY + halfHeight) * darkeningPerRow);
      }
  };

  const drawText = (text: string, x: number, y: number, colour: string, dotSize: number) => {
    for (const [n, character] of [...text].entries())
      for (const [i, dot] of [...(GLYPHS[character] ?? '')].entries()) {
        const column = n * (GLYPH_COLUMNS + 1) + (i % GLYPH_COLUMNS);
        const row = floor(i / GLYPH_COLUMNS);
        if (dot === '1') box(x + column * dotSize, y + row * dotSize, dotSize, dotSize, colour);
      }
  };

  return { paint, paintGrey, paintLight, paintPressed, box, body: drawBody, text: drawText };
}
