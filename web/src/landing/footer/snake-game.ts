import { wrap } from '../../shared/numbers.ts';

export type Cell = readonly [x: number, y: number];
export type Steering = 'itself' | 'pointer' | 'keys';

export interface FallingPiece {
  x: number;
  y: number;
  speedX: number;
  speedY: number;
  isHead: boolean;
}

interface Field {
  columns: number;
  rows: number;
  dots: readonly Cell[];
}

export const DOT = 0;
const NO_DOT = -1;
const START_LENGTH = 5;
const LONGEST = 46;
const DOTS_PER_GROWTH = 4;
const STEPS_UNTIL_DOT_RETURNS = 190;
const STEPS_UNTIL_ALL_RETURN = 8;
const FLASH_STEPS = 8;
const FALL_STEPS = 16;
const GRAVITY = 0.28;
const KEPT_TURNS = 3;
const RIGHT: Cell = [1, 0];
const DIRECTIONS: readonly Cell[] = [RIGHT, [-1, 0], [0, -1], [0, 1]];

const isSameCell = (a: Cell, b: Cell): boolean => a[0] === b[0] && a[1] === b[1];

export class SnakeGame {
  columns = 0;
  rows = 0;
  body: Cell[] = [];
  direction: Cell = RIGHT;
  steering: Steering = 'itself';
  target: Cell | null = null;
  fallingPieces: FallingPiece[] = [];
  eaten = 0;
  flash = 0;

  private field = new Int16Array(0);
  private turns: Cell[] = [];
  private growth = 0;
  private fallStepsLeft = 0;
  private readonly waitsAtTarget: boolean;

  constructor(waitsAtTarget: boolean) {
    this.waitsAtTarget = waitsAtTarget;
  }

  get isFalling(): boolean {
    return this.fallStepsLeft > 0;
  }

  get head(): Cell {
    return this.body[0] ?? [0, 0];
  }

  stepsUntilDot(x: number, y: number): number {
    return this.field[this.indexOf(x, y)] ?? NO_DOT;
  }

  layOut({ columns, rows, dots }: Field): void {
    this.columns = columns;
    this.rows = rows;
    this.field = new Int16Array(columns * rows).fill(NO_DOT);
    for (const [x, y] of dots) this.field[this.indexOf(x, y)] = DOT;
    this.startOver();
  }

  reset(): void {
    this.letGo();
    this.fallingPieces = [];
    this.fallStepsLeft = 0;
    this.flash = 0;
    this.field = this.field.map((steps) => Math.min(steps, DOT));
    if (this.field.length) this.startOver();
  }

  goTo(target: Cell): void {
    this.steering = 'pointer';
    this.target = target;
  }

  letGo(): void {
    this.steering = 'itself';
    this.target = null;
  }

  turn(direction: Cell): void {
    if (this.steering !== 'keys') {
      this.steering = 'keys';
      this.target = null;
      this.eaten = 0;
    }
    if (this.turns.length < KEPT_TURNS) this.turns.push(direction);
  }

  step(): void {
    this.field = this.field.map((steps) => (steps > DOT ? steps - 1 : steps));
    if (this.flash) this.flash--;
    if (this.isFalling) this.fallOn();
    else if (this.chooseDirection()) this.advance();
  }

  private indexOf(x: number, y: number): number {
    return y * this.columns + x;
  }

  private startOver(): void {
    const y = this.rows - 2;
    this.body = Array.from({ length: START_LENGTH }, (_, i): Cell => [wrap(3 - i, this.columns), y]);
    this.direction = RIGHT;
    this.turns = [];
    this.growth = 0;
    this.eaten = 0;
  }

  private chooseDirection(): boolean {
    if (this.steering === 'keys') {
      this.takeNextTurn();
      return true;
    }
    const { head, target } = this;
    if (this.steering === 'pointer' && target && isSameCell(target, head)) {
      if (this.waitsAtTarget) return false;
      this.letGo();
    }
    const next = this.nextCell();
    if (!next) {
      this.fallApart();
      return false;
    }
    this.direction = [next[0] - head[0], next[1] - head[1]];
    return true;
  }

  private takeNextTurn(): void {
    const [x, y] = this.direction;
    const isBackwards = (turn: Cell) => turn[0] === -x && turn[1] === -y;
    while (this.turns.length) {
      const turn = this.turns.shift();
      if (turn && !isBackwards(turn)) {
        this.direction = turn;
        return;
      }
    }
  }

  private nextCell(): Cell | null {
    const { target } = this;
    return (
      (this.steering === 'pointer' && target && this.firstStepTowards((cell) => isSameCell(cell, target))) ||
      this.firstStepTowards(([x, y]) => this.stepsUntilDot(x, y) === DOT) ||
      this.firstStepTowards(() => true)
    );
  }

  private firstStepTowards(isGoal: (cell: Cell) => boolean): Cell | null {
    const { columns, rows, head } = this;
    const start = this.indexOf(...head);
    const blocked = new Set(this.body.slice(0, -1).map(([x, y]) => this.indexOf(x, y)));
    const firstSteps = new Map<number, Cell | null>([[start, null]]);
    const queue: Cell[] = [head];
    for (const cell of queue) {
      const [x, y] = cell;
      const firstStep = firstSteps.get(this.indexOf(x, y)) ?? null;
      if (firstStep && isGoal(cell)) return firstStep;
      for (const [dx, dy] of [this.direction, ...DIRECTIONS]) {
        const next: Cell = [x + dx, y + dy];
        const index = this.indexOf(...next);
        const isOutside = next[0] < 0 || next[1] < 0 || next[0] >= columns || next[1] >= rows;
        if (isOutside || firstSteps.has(index) || blocked.has(index)) continue;
        firstSteps.set(index, firstStep ?? next);
        queue.push(next);
      }
    }
    return null;
  }

  private advance(): void {
    const [headX, headY] = this.head;
    const next: Cell = [wrap(headX + this.direction[0], this.columns), wrap(headY + this.direction[1], this.rows)];
    if (this.body.slice(0, -1).some((cell) => isSameCell(cell, next))) {
      this.fallApart();
      return;
    }
    this.body.unshift(next);
    if (this.stepsUntilDot(...next) === DOT) this.eat(next);
    if (this.growth) this.growth--;
    else this.body.pop();
  }

  private eat([x, y]: Cell): void {
    this.field[this.indexOf(x, y)] = STEPS_UNTIL_DOT_RETURNS;
    this.eaten++;
    if (this.eaten % DOTS_PER_GROWTH === 0 && this.body.length < LONGEST) this.growth++;
    if (this.field.includes(DOT)) return;
    this.flash = FLASH_STEPS;
    this.field = this.field.map((steps) => (steps > DOT ? STEPS_UNTIL_ALL_RETURN : steps));
  }

  private fallApart(): void {
    this.fallingPieces = this.body.map(([x, y], i) => ({
      x,
      y,
      speedY: -Math.random() * 0.9,
      speedX: (Math.random() - 0.5) * 0.7,
      isHead: i === 0,
    }));
    this.fallStepsLeft = FALL_STEPS;
    this.body = [];
    this.eaten = 0;
  }

  private fallOn(): void {
    for (const piece of this.fallingPieces) {
      piece.speedY += GRAVITY;
      piece.x += piece.speedX;
      piece.y += piece.speedY;
    }
    this.fallStepsLeft--;
    if (this.isFalling) return;
    this.fallingPieces = [];
    this.startOver();
  }
}
