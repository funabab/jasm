import { wrap } from '../../../shared/numbers.ts';
import { AT_REST, BRIGHT, RED, SIGN, clamp } from './pen.ts';
import type { FeatureDrawing, Pen } from './pen.ts';

const SCREEN_X = 8;
const SCREEN_Y = 13;
const WIDTH = 58;
const HEIGHT = 44;
const BALL = 3;
const PADDLE_WIDTH = 13;
const BRICK_WIDTH = 10;
const BRICK_HEIGHT = 4;
const BRICKS_TOP = 3;
const BRICK_ROWS = 3;
const SIGNAL_BARS = 4;
const SIGNAL_X = 78;
const FIRST_BAR_GOES_AT = 14;
const STEPS_PER_BAR = 6;
const GAME_STEP_AT_REST = 58;
const LOST_BAR = '#4c4c4c';

const { floor } = Math;

function thereAndBack(travelled: number, distance: number): number {
  const onRound = wrap(travelled, 2 * distance);
  return onRound < distance ? onRound : 2 * distance - onRound;
}

function drawGame(pen: Pen, gameStep: number, ballColour: string): void {
  const ballX = thereAndBack(20 + gameStep * 2, WIDTH - BALL);
  const ballY = 12 + thereAndBack(18 + gameStep * 2, 26);
  const paddleX = clamp(ballX - 5, 0, WIDTH - PADDLE_WIDTH);
  const bricksHit = 1 + floor(gameStep / 22);
  pen.body({ centreX: SCREEN_X + 28.5, centreY: SCREEN_Y + 21.5, halfWidth: 33, halfHeight: 26, corner: 5 });
  pen.box(SCREEN_X, SCREEN_Y, WIDTH, HEIGHT, (i, j, x, y) => {
    const isBall = x >= ballX && x < ballX + BALL && y >= ballY && y < ballY + BALL;
    const isPaddle = y >= 40 && y < 42 && x >= paddleX && x < paddleX + PADDLE_WIDTH;
    const column = floor(x / BRICK_WIDTH);
    const row = floor((y - BRICKS_TOP) / BRICK_HEIGHT);
    const isInBricks = y >= BRICKS_TOP && row < BRICK_ROWS;
    const isBetweenBricks = x % BRICK_WIDTH === 0 || (y - BRICKS_TOP) % BRICK_HEIGHT === 0;
    const isBrick = isInBricks && !isBetweenBricks && (column * 7 + row * 5) % 11 > bricksHit;
    if (isBall) pen.paint(i, j, ballColour);
    else if (isPaddle) pen.paint(i, j, SIGN);
    else pen.paintLight(i, j, isBrick ? 3.6 - row * 0.8 : 0.2 + y * 0.008);
  });
}

function drawSignal(pen: Pen, lostBars: number): void {
  const width = 7;
  for (let bar = 0; bar < SIGNAL_BARS; bar++) {
    const height = 9 + bar * 9;
    const isLost = bar >= SIGNAL_BARS - lostBars;
    pen.box(SIGNAL_X + bar * 9, 54 - height, width, height, (x, y, column, row) => {
      const isEdge = column === 0 || row === 0 || column === width - 1 || row === height - 1;
      if (!isLost) pen.paintLight(x, y, 4 - row * 0.03);
      else if (isEdge) pen.paint(x, y, LOST_BAR);
    });
  }
  if (lostBars < SIGNAL_BARS) return;
  for (let i = 0; i < 9; i++) {
    pen.box(SIGNAL_X + i, 16 + i, 2, 1, RED);
    pen.box(SIGNAL_X + i, 24 - i, 2, 1, RED);
  }
}

export const noConnection: FeatureDrawing = {
  steps: 66,
  draw(pen, step) {
    const isAtRest = step === AT_REST;
    const lostBars = clamp(floor((step - FIRST_BAR_GOES_AT) / STEPS_PER_BAR), 0, SIGNAL_BARS);
    drawGame(pen, isAtRest ? GAME_STEP_AT_REST : step, isAtRest ? BRIGHT : RED);
    drawSignal(pen, isAtRest ? SIGNAL_BARS : lostBars);
  },
};
