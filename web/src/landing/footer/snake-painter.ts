import { getContext2d } from '../../shared/canvas.ts';
import { BODY_COLOUR } from '../../shared/runner.ts';
import { DOT } from './snake-game.ts';
import type { Cell, SnakeGame } from './snake-game.ts';

const DOT_COLOUR = '#5e5e5e';
const FLASHING_DOT_COLOUR = '#d0d0d0';
const BARE_COLOUR = '#2a2a2a';
const TARGET_COLOUR = '#8a4541';
const EYE_COLOUR = '#191919';
const PIECE_COLOUR = '#9c9c9c';
const BODY_GREYS = ['#e0e0e0', '#cccccc', '#b4b4b4', '#9c9c9c', '#868686', '#707070'];
const DOT_SIZE = 0.72;
const EYE_SIZE = 0.24;
const EYE_FROM_MIDDLE = 0.24;
const EYES_FORWARD = 0.14;
const HIGHEST_PIXEL_RATIO = 2;
const CORNERS: readonly Cell[] = [
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
];

export class SnakePainter {
  private readonly canvas: HTMLCanvasElement;
  private readonly context: CanvasRenderingContext2D;
  private cellPx = 1;
  private leftPx = 0;
  private pixelRatio = 1;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.context = getContext2d(canvas);
  }

  resize(width: number, cellPx: number, columns: number, rows: number): void {
    const { canvas } = this;
    this.cellPx = cellPx;
    this.leftPx = Math.round((width - columns * cellPx) / 2);
    this.pixelRatio = Math.min(HIGHEST_PIXEL_RATIO, devicePixelRatio || 1);
    canvas.style.height = `${rows * cellPx}px`;
    canvas.width = Math.round(width * this.pixelRatio);
    canvas.height = Math.round(rows * cellPx * this.pixelRatio);
  }

  cellAt(event: MouseEvent, { columns, rows }: SnakeGame): Cell {
    const { left, top } = this.canvas.getBoundingClientRect();
    const x = Math.floor((event.clientX - left - this.leftPx) / this.cellPx);
    const y = Math.floor((event.clientY - top) / this.cellPx);
    return [Math.min(columns - 1, Math.max(0, x)), Math.min(rows - 1, Math.max(0, y))];
  }

  draw(game: SnakeGame): void {
    this.context.setTransform(this.pixelRatio, 0, 0, this.pixelRatio, 0, 0);
    this.context.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.drawField(game);
    if (game.target) this.drawTarget(game.target);
    this.drawBody(game.body);
    if (game.body.length) this.drawHead(game.head, game.direction);
    for (const { x, y, isHead } of game.fallingPieces)
      if (y < game.rows) this.fillCell(x, y, isHead ? BODY_COLOUR : PIECE_COLOUR, 0.8);
  }

  private fillCell(x: number, y: number, colour: string, size: number): void {
    const { cellPx } = this;
    const sizePx = cellPx * size;
    const margin = (cellPx - sizePx) / 2;
    this.context.fillStyle = colour;
    this.context.fillRect(
      Math.round(this.leftPx + x * cellPx + margin),
      Math.round(y * cellPx + margin),
      Math.round(sizePx),
      Math.round(sizePx),
    );
  }

  private drawField(game: SnakeGame): void {
    const dotColour = game.flash % 2 ? FLASHING_DOT_COLOUR : DOT_COLOUR;
    for (let y = 0; y < game.rows; y++)
      for (let x = 0; x < game.columns; x++) {
        const steps = game.stepsUntilDot(x, y);
        if (steps === DOT) this.fillCell(x, y, dotColour, DOT_SIZE);
        else if (steps > 0 && steps <= 12) this.fillCell(x, y, '#464646', 0.56);
        else if (steps > 0 && steps < 24) this.fillCell(x, y, '#333333', 0.4);
        else this.fillCell(x, y, BARE_COLOUR, 0.2);
      }
  }

  private drawTarget([x, y]: Cell): void {
    for (const [dx, dy] of CORNERS) this.fillCell(x + dx, y + dy, TARGET_COLOUR, 0.32);
  }

  private drawBody(body: readonly Cell[]): void {
    for (let i = body.length - 1; i > 0; i--) {
      const cell = body[i];
      const next = body[i - 1];
      const grey = BODY_GREYS[Math.floor((i / body.length) * BODY_GREYS.length)];
      if (!cell || !next || !grey) continue;
      const [x, y] = cell;
      const [nextX, nextY] = next;
      this.fillCell(x, y, grey, 0.86);
      const isBesideNext = Math.abs(nextX - x) + Math.abs(nextY - y) === 1;
      if (isBesideNext) this.fillCell((x + nextX) / 2, (y + nextY) / 2, grey, 0.6);
    }
  }

  private drawHead([x, y]: Cell, [dx, dy]: Cell): void {
    this.fillCell(x, y, BODY_COLOUR, 1);
    for (const side of [-EYE_FROM_MIDDLE, EYE_FROM_MIDDLE])
      this.fillCell(
        x + dx * EYES_FORWARD + (dy ? side : 0),
        y + dy * EYES_FORWARD + (dx ? side : 0),
        EYE_COLOUR,
        EYE_SIZE,
      );
  }
}
