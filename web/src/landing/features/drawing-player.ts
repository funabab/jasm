import { getContext2d } from '../../shared/canvas.ts';
import { reducedMotion } from '../../shared/media-queries.ts';
import { DRAWINGS } from './drawings/all-drawings.ts';
import { AT_REST, COLUMNS, ROWS, createPen } from './drawings/pen.ts';
import { keepSquaresWhole } from './whole-pixels.ts';

export interface DrawingPlayer {
  canvas: HTMLCanvasElement;
  play(): void;
}

export const STEP_MS = 83;
const SQUARE_PX = 3;

export function createDrawingPlayer(canvas: HTMLCanvasElement): DrawingPlayer {
  const name = canvas.dataset.art ?? '';
  const drawing = DRAWINGS[name];
  if (!drawing) throw new Error(`there is no drawing "${name}"`);
  const context = getContext2d(canvas);
  context.scale(SQUARE_PX, SQUARE_PX);
  const pen = createPen(context);
  let timer: ReturnType<typeof setTimeout> | undefined;

  const draw = (step: number) => {
    context.clearRect(0, 0, COLUMNS, ROWS);
    drawing.draw(pen, step);
  };
  const playFrom = (step: number) => {
    const isOver = step >= drawing.steps;
    draw(isOver ? AT_REST : step);
    timer = isOver ? undefined : setTimeout(() => playFrom(step + 1), STEP_MS);
  };
  const play = () => {
    if (!timer && !reducedMotion.matches) playFrom(0);
  };

  draw(AT_REST);
  keepSquaresWhole(canvas, COLUMNS, SQUARE_PX);
  const cell = canvas.closest('article');
  cell?.addEventListener('pointerenter', play);
  cell?.addEventListener('pointerdown', play);
  return { canvas, play };
}
