import { coverSize, paintCover } from '../../web/src/player/library/covers.ts';
import type { CoverSubject } from '../../web/src/player/library/covers.ts';
import { bayerThreshold } from '../../web/src/shared/bayer.ts';
import { getContext2d } from '../../web/src/shared/canvas.ts';
import { runnerSquares } from '../../web/src/shared/runner.ts';

export interface ShownGame extends CoverSubject {
  title: string;
  picture?: string;
}
declare global {
  var drawSharePicture: (game: ShownGame) => Promise<string>;
}
type Source = HTMLImageElement | HTMLCanvasElement;
type Rgb = readonly [red: number, green: number, blue: number];

const WIDTH = 1200;
const HEIGHT = 630;
const MARGIN = 64;
const FONT = '"Bricolage Grotesque"';
const GROUND = '#171717';
const GROUND_LEVEL = 22;
const INK = '#e6e6e6';
const QUIET_INK = '#8e8e8e';
const WIDEST_GAME = 560;
const CUT_FOR_WHOLE_PIXELS = 1.07;
const GLOW_CELL = 10;
const GLOW_COLUMNS = 13;
const GLOW_SOURCE_WIDTH = 0.2;
const LARGEST_TITLE = 100;
const SMALLEST_TITLE = 40;
const TITLE_TRACKING = 0.032;
const TITLE_LINE_HEIGHT = 0.98;
const TITLE_HEIGHT = 330;
const MARK_SQUARE = 5;
const MARK_TOP = 56;
const LAST_BASELINE = HEIGHT - 56 - 11;

const canvas = document.querySelector('canvas') ?? document.createElement('canvas');
const context = getContext2d(canvas, { willReadFrequently: true });

function setFont(size: number, tracking: number): void {
  context.font = `800 ${size}px ${FONT}`;
  context.letterSpacing = `${-tracking * size}px`;
}

interface Lines {
  count: number;
  unevenness: number;
  lastBegins: number;
}

function breakIntoEvenLines(title: string, room: number): string[] | null {
  const words = title.split(/\s+/);
  const bestUpTo: (Lines | undefined)[] = [{ count: 0, unevenness: 0, lastBegins: 0 }];
  for (let end = 1; end <= words.length; end++)
    for (let start = 0; start < end; start++) {
      const width = context.measureText(words.slice(start, end).join(' ')).width;
      const before = bestUpTo[start];
      if (width > room || !before) continue;
      const count = before.count + 1;
      const unevenness = before.unevenness + width * width;
      const best = bestUpTo[end];
      if (!best || count < best.count || (count === best.count && unevenness < best.unevenness))
        bestUpTo[end] = { count, unevenness, lastBegins: start };
    }
  const lines: string[] = [];
  for (let end = words.length; end > 0;) {
    const best = bestUpTo[end];
    if (!best) return null;
    lines.unshift(words.slice(best.lastBegins, end).join(' '));
    end = best.lastBegins;
  }
  return lines;
}

function shorten(title: string, room: number): string {
  let kept = title;
  while (kept && context.measureText(`${kept}…`).width > room) kept = kept.slice(0, -1);
  return `${kept}…`;
}

function setTitle(title: string, room: number): { size: number; lines: string[] } {
  for (let size = LARGEST_TITLE; size >= SMALLEST_TITLE; size -= 4) {
    setFont(size, TITLE_TRACKING);
    const lines = breakIntoEvenLines(title, room);
    if (lines && lines.length * size * TITLE_LINE_HEIGHT <= TITLE_HEIGHT) return { size, lines };
  }
  setFont(SMALLEST_TITLE, TITLE_TRACKING);
  return { size: SMALLEST_TITLE, lines: [shorten(title, room)] };
}

async function pictureOf(game: ShownGame): Promise<Source> {
  if (game.picture) {
    const image = new Image();
    image.src = game.picture;
    await image.decode();
    return image;
  }
  const cover = document.createElement('canvas');
  const [width, height] = coverSize(game);
  paintCover(game, cover, width, height);
  return cover;
}

function drawGame(source: Source): number {
  const wholePixels = Math.ceil(HEIGHT / source.height);
  const scale = wholePixels * source.height <= HEIGHT * CUT_FOR_WHOLE_PIXELS ? wholePixels : HEIGHT / source.height;
  const width = Math.min(WIDEST_GAME, Math.round(source.width * scale));
  const shownWidth = width / scale;
  const shownHeight = HEIGHT / scale;
  const cutLeft = (source.width - shownWidth) / 2;
  const cutTop = (source.height - shownHeight) / 2;
  context.imageSmoothingEnabled = false;
  context.drawImage(source, cutLeft, cutTop, shownWidth, shownHeight, WIDTH - width, 0, width, HEIGHT);
  return width;
}

function averageColour(pixels: Uint8ClampedArray, width: number, top: number, bottom: number): Rgb {
  let red = 0;
  let green = 0;
  let blue = 0;
  let count = 0;
  for (let y = top; y < bottom; y += 5)
    for (let x = 0; x < width; x += 5) {
      const at = (y * width + x) * 4;
      red += pixels[at] ?? 0;
      green += pixels[at + 1] ?? 0;
      blue += pixels[at + 2] ?? 0;
      count++;
    }
  return [red / count, green / count, blue / count];
}

function drawGlow(gameWidth: number): void {
  const gameLeft = WIDTH - gameWidth;
  const sourceWidth = Math.round(gameWidth * GLOW_SOURCE_WIDTH);
  const pixels = context.getImageData(gameLeft, 0, sourceWidth, HEIGHT).data;
  for (let row = 0; row < HEIGHT / GLOW_CELL; row++) {
    const y = row * GLOW_CELL;
    const colour = averageColour(pixels, sourceWidth, Math.max(0, y - 20), Math.min(HEIGHT, y + 30));
    const [red, green, blue] = colour;
    const luminance = (0.3 * red + 0.59 * green + 0.11 * blue) / 255;
    for (let column = 0; column < GLOW_COLUMNS; column++) {
      const nearness = 1 - (column + 0.5) / GLOW_COLUMNS;
      if (Math.min(0.75, nearness ** 1.5 * (0.45 + 0.75 * luminance)) <= bayerThreshold(column, row)) continue;
      const shade = colour.map((level) => Math.floor(GROUND_LEVEL + level * (0.25 + 0.4 * nearness)));
      context.fillStyle = `rgb(${shade.join()})`;
      context.fillRect(gameLeft - (column + 1) * GLOW_CELL, y, GLOW_CELL, GLOW_CELL);
    }
  }
}

function drawMark(): void {
  for (const [x, y, width, height, colour] of runnerSquares()) {
    context.fillStyle = colour;
    context.fillRect(
      MARGIN + (x + 4) * MARK_SQUARE,
      MARK_TOP + y * MARK_SQUARE,
      width * MARK_SQUARE,
      height * MARK_SQUARE,
    );
  }
  context.fillStyle = INK;
  setFont(34, 0.005);
  context.fillText('JASM', MARGIN + 61, 83);
}

function drawWords(title: string, room: number): void {
  const { size, lines } = setTitle(title, room);
  context.fillStyle = QUIET_INK;
  setFont(44, 0.025);
  context.fillText('Play it in your browser', MARGIN, LAST_BASELINE);
  context.fillStyle = INK;
  setFont(size, TITLE_TRACKING);
  lines.forEach((line, i) => {
    const linesBelow = lines.length - 1 - i;
    const baseline = LAST_BASELINE - 62 - linesBelow * size * TITLE_LINE_HEIGHT;
    context.fillText(line, MARGIN - size * 0.03, baseline);
  });
}

async function drawSharePicture(game: ShownGame): Promise<string> {
  const source = await pictureOf(game);
  context.fillStyle = GROUND;
  context.fillRect(0, 0, WIDTH, HEIGHT);
  const gameWidth = drawGame(source);
  drawGlow(gameWidth);
  context.textBaseline = 'alphabetic';
  drawMark();
  drawWords(game.title, WIDTH - gameWidth - MARGIN - GLOW_COLUMNS * GLOW_CELL);
  return canvas.toDataURL('image/png').slice('data:image/png;base64,'.length);
}

await Promise.all([document.fonts.load(`800 100px ${FONT}`), document.fonts.load(`800 34px ${FONT}`)]);
globalThis.drawSharePicture = drawSharePicture;
