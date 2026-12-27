import { bayerThreshold } from '../../shared/bayer.ts';
import { $, getElementOf } from '../../shared/dom.ts';
import { EYE_COLOUR, runnerSquares } from '../../shared/runner.ts';

export type ShowLoading = (message: string, progress: number | null, detail: string) => void;

const DOTS_PER_SQUARE = 2;
const MARK_COLUMNS = 18;
const MARK_ROWS = 12;
const TRAIL_SQUARES = 4;
const EYELID_ROWS = 5;
const LOOSENESS_DOTS = 16 / 3;

function addMarkDots(svg: SVGSVGElement): SVGRectElement[] {
  const squares = runnerSquares();
  const dots: { filledAt: number; rect: SVGRectElement }[] = [];
  for (let y = 0; y < MARK_ROWS; y++)
    for (let x = 0; x < MARK_COLUMNS; x++) {
      const squareX = x / DOTS_PER_SQUARE - TRAIL_SQUARES;
      const squareY = y / DOTS_PER_SQUARE;
      const square = squares.findLast(
        ([left, top, width, height]) =>
          squareX >= left && squareX < left + width && squareY >= top && squareY < top + height,
      );
      if (!square) continue;
      const colour = square[4];
      const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      for (const [name, value] of Object.entries({ x, y, width: 1, height: 1, fill: colour }))
        rect.setAttribute(name, String(value));
      if (colour === EYE_COLOUR) {
        rect.classList.add('eye');
        if (y < EYELID_ROWS) rect.classList.add('lid');
      }
      svg.append(rect);
      dots.push({ filledAt: x + bayerThreshold(x, y) * LOOSENESS_DOTS, rect });
    }
  return dots.sort((a, b) => a.filledAt - b.filledAt).map(({ rect }) => rect);
}

export function createLoadingScreen(section: HTMLElement): ShowLoading {
  const messageLine = $('.veil-what', section);
  const detailLine = $('.veil-more', section);
  const markDots = addMarkDots(getElementOf(SVGSVGElement, '.fill', section));
  return (message, progress, detail) => {
    messageLine.textContent = message;
    detailLine.textContent = detail;
    const filled = progress === null ? 0 : Math.max(1, progress * markDots.length);
    for (const [i, dot] of markDots.entries()) dot.classList.toggle('on', i < filled);
  };
}
