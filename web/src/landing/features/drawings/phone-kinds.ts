import { AT_REST, DARK, easeOut } from './pen.ts';
import type { FeatureDrawing, Pen } from './pen.ts';
import { heightOfJump, paintGameTone, tinyGameTone } from './tiny-game.ts';

interface Turn {
  isOn: boolean;
  isAnyOn: boolean;
  step: number;
}
interface KeyRows {
  x: number;
  y: number;
  rows: number;
  width: number;
  spacing: number;
}

const STEPS_PER_PHONE = 26;
const STEPS_TO_OPEN = 6;
const LIT_BUTTON = '#6c6c6c';

const { floor, max, min, round } = Math;

const openedShare = ({ isOn, step }: Turn) => (isOn ? easeOut(step / STEPS_TO_OPEN) : 1);

function drawScreen(pen: Pen, turn: Turn, x: number, y: number, width: number, height: number): void {
  const scrolled = STEPS_PER_PHONE + turn.step;
  const game = { scrolled, height: round(heightOfJump(scrolled, 32, 41, 8)), isRunnerRed: true };
  pen.box(x, y, width, height, (i, j, column, row) => {
    if (turn.isOn) paintGameTone(pen, i, j, tinyGameTone(column + 6, row + 38 - height, game));
    else pen.paintLight(i, j, turn.isAnyOn ? 0.25 : 0.5 + (row / height) * 1.1);
  });
}

function drawKeys(pen: Pen, { isOn, step }: Turn, { x, y, rows, width, spacing }: KeyRows): void {
  const pressed = isOn && step > 4 ? (floor(step / 2) * 5 + 3) % (rows * 3) : -1;
  for (let row = 0; row < rows; row++)
    for (let column = 0; column < 3; column++)
      pen.box(x + column * spacing, y + row * 5, width, 3, row * 3 + column === pressed ? pen.paintPressed : DARK);
}

function drawBar(pen: Pen, turn: Turn): void {
  pen.body({ centreX: 20, centreY: 36, halfWidth: 12, halfHeight: 32, corner: 6, brightness: 3.2 });
  drawScreen(pen, turn, 11, 10, 19, 22);
  pen.box(17, 36, 7, 5, DARK);
  pen.paint(20, 38, LIT_BUTTON);
  drawKeys(pen, turn, { x: 11, y: 45, rows: 4, width: 5, spacing: 7 });
}

function drawFlip(pen: Pen, turn: Turn): void {
  const hinge = 36;
  const lidHeight = max(2, round(30 * openedShare(turn)));
  pen.body({ centreX: 60, centreY: 53, halfWidth: 14, halfHeight: 16, corner: 5, brightness: 3 });
  pen.box(56, 41, 9, 5, DARK);
  drawKeys(pen, turn, { x: 50, y: 49, rows: 4, width: 6, spacing: 8 });
  pen.body({
    centreX: 60,
    centreY: hinge - lidHeight / 2,
    halfWidth: 14,
    halfHeight: lidHeight / 2 + 0.5,
    corner: min(5, lidHeight / 2),
    brightness: 3.4,
  });
  if (lidHeight > 12) drawScreen(pen, turn, 50, hinge - lidHeight + 4, 21, lidHeight - 8);
  pen.box(48, 35, 25, 3, (x, y) => pen.paintGrey(x, y, y === 35 ? 3.6 : 1));
}

function drawSlider(pen: Pen, turn: Turn): void {
  const slid = round(16 * openedShare(turn));
  pen.body({ centreX: 100, centreY: 50, halfWidth: 13, halfHeight: 17, corner: 5, brightness: 2.4 });
  drawKeys(pen, turn, { x: 90, y: 52, rows: 3, width: 6, spacing: 8 });
  pen.body({ centreX: 100, centreY: 42 - slid, halfWidth: 13, halfHeight: 22, corner: 5, brightness: 3.3 });
  drawScreen(pen, turn, 90, 24 - slid, 21, 26);
  pen.box(95, 53 - slid, 11, 7, DARK);
  pen.paint(100, 56 - slid, LIT_BUTTON);
}

export const phoneKinds: FeatureDrawing = {
  steps: STEPS_PER_PHONE * 3,
  draw(pen, step) {
    const isAnyOn = step !== AT_REST;
    for (const [i, drawPhone] of [drawBar, drawFlip, drawSlider].entries())
      drawPhone(pen, {
        isOn: isAnyOn && floor(step / STEPS_PER_PHONE) === i,
        isAnyOn,
        step: isAnyOn ? step % STEPS_PER_PHONE : 0,
      });
  },
};
