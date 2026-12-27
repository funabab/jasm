import { localStore, readItem, writeItem } from '../../emulator/storage/web-storage.ts';
import { $, getElementOf } from '../../shared/dom.ts';
import { isNumber } from '../../shared/guards.ts';
import { coarsePointer, reducedMotion } from '../../shared/media-queries.ts';
import { DOT_LETTERS } from './dot-letters.ts';
import { SnakeGame } from './snake-game.ts';
import type { Cell } from './snake-game.ts';
import { SnakePainter } from './snake-painter.ts';

const STEP_MS = 95;
const BEST_KEY = 'snake-best';
const ONE_LINE = ['BLOODY JASM'];
const TWO_LINES = ['BLOODY', 'JASM'];
const ONE_LINE_PX = 640;
const LETTER_COLUMNS = 6;
const LINE_ROWS = 9;
const ROWS_ABOVE = 3;
const ROWS_ROUND_LETTERS = 6;
const LARGEST_CELL_PX = 13;
const DIRECTION_OF_KEY: Record<string, Cell> = {
  ArrowRight: [1, 0],
  ArrowLeft: [-1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

const columnsOf = (line: string): number => line.length * LETTER_COLUMNS - 1;

function dotsOf(lines: string[], columns: number): Cell[] {
  const dots: Cell[] = [];
  lines.forEach((line, lineIndex) => {
    const left = Math.floor((columns - columnsOf(line)) / 2);
    const top = ROWS_ABOVE + lineIndex * LINE_ROWS;
    [...line].forEach((letter, letterIndex) => {
      DOT_LETTERS[letter]?.forEach((row, y) => {
        [...row].forEach((dot, x) => {
          if (dot === '1') dots.push([left + letterIndex * LETTER_COLUMNS + x, top + y]);
        });
      });
    });
  });
  return dots;
}

class FooterSnake {
  private readonly line: HTMLElement;
  private readonly score: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly painter: SnakePainter;
  private readonly game = new SnakeGame(!coarsePointer.matches);
  private best = readItem(localStore, BEST_KEY, isNumber) ?? 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private isVisible = false;
  private width = 0;

  constructor(footer: HTMLElement) {
    this.line = $('.snake-line', footer);
    this.score = $('.snake-score', footer);
    this.canvas = getElementOf(HTMLCanvasElement, '.snake', footer);
    this.painter = new SnakePainter(this.canvas);
    $('.snake-how', footer).textContent = coarsePointer.matches
      ? 'Tap where the snake should go.'
      : 'Point where the snake should go, or click and use the arrow keys.';
    this.listenToVisitor();
    new IntersectionObserver((entries) => this.setVisible(entries.at(-1)?.isIntersecting ?? false)).observe(
      this.canvas,
    );
    document.addEventListener('visibilitychange', () => this.wake());
    reducedMotion.addEventListener('change', () => this.wake());
    new ResizeObserver(() => {
      if (this.canvas.clientWidth !== this.width) this.fit();
    }).observe(this.canvas);
    this.fit();
  }

  private listenToVisitor(): void {
    const { canvas, game } = this;
    const sendTo = (event: MouseEvent) => {
      game.goTo(this.painter.cellAt(event, game));
      this.wake();
    };
    canvas.addEventListener('pointermove', (event) => {
      if (event.pointerType === 'mouse' && game.steering !== 'keys') sendTo(event);
    });
    canvas.addEventListener('pointerleave', (event) => {
      if (event.pointerType === 'mouse' && game.steering === 'pointer') game.letGo();
    });
    canvas.addEventListener('click', sendTo);
    canvas.addEventListener('keydown', (event) => {
      const direction = DIRECTION_OF_KEY[event.key];
      if (!direction) return;
      event.preventDefault();
      game.turn(direction);
      this.wake();
    });
    canvas.addEventListener('blur', () => {
      if (game.steering === 'keys') game.letGo();
    });
  }

  private fit(): void {
    const width = this.canvas.clientWidth;
    this.width = width;
    if (!width) return;
    const lines = width < ONE_LINE_PX ? TWO_LINES : ONE_LINE;
    const widest = Math.max(...lines.map(columnsOf));
    const cellPx = Math.floor(Math.min(this.line.clientWidth / widest, width / (widest + 3), LARGEST_CELL_PX));
    const columns = Math.ceil(width / cellPx);
    const rows = lines.length * LINE_ROWS - 2 + ROWS_ROUND_LETTERS;
    this.painter.resize(width, cellPx, columns, rows);
    this.game.layOut({ columns, rows, dots: dotsOf(lines, columns) });
    this.draw();
  }

  private setVisible(isVisible: boolean): void {
    const wasVisible = this.isVisible;
    this.isVisible = isVisible;
    if (isVisible) this.wake();
    else if (wasVisible) this.reset();
  }

  private reset(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.canvas.blur();
    this.game.reset();
    this.draw();
  }

  private wake(): void {
    const { game } = this;
    const isMoving = game.steering !== 'itself' || game.isFalling || !reducedMotion.matches;
    if (!this.timer && this.isVisible && !document.hidden && isMoving)
      this.timer = setTimeout(() => this.step(), STEP_MS);
  }

  private step(): void {
    this.timer = undefined;
    if (!this.game.columns) return;
    this.game.step();
    this.keepBest();
    this.draw();
    this.wake();
  }

  private keepBest(): void {
    const { steering, eaten } = this.game;
    if (steering !== 'keys' || eaten <= this.best) return;
    this.best = eaten;
    writeItem(localStore, BEST_KEY, eaten);
  }

  private draw(): void {
    const { eaten, steering } = this.game;
    this.painter.draw(this.game);
    this.score.textContent = `${eaten} eaten${steering === 'keys' ? ` · Best ${this.best}` : ''}`;
  }
}

export function startFooterSnake(footer: HTMLElement): void {
  new FooterSnake(footer);
}
