import { AT_REST, LIT_RIM, RED, SHADED_RIM, easeOut } from './pen.ts';
import type { FeatureDrawing, Pen } from './pen.ts';
import { heightOfJump, paintGameTone, tinyGameTone } from './tiny-game.ts';

const SCREEN_X = 9;
const SCREEN_Y = 14;
const PICTURES_X = 84;
const MOVE_STEPS = 8;
const SAVED_AT = 26;
const FALLS_AT = 48;
const PIT_AT = 52;
const PICKED_AT = 58;
const BACK_AT = PICKED_AT + MOVE_STEPS;

const { max, min, round } = Math;
const pictureY = (place: number) => 1 + place * 24;

function drawScreen(pen: Pen, step: number): void {
  const isBack = step >= BACK_AT;
  const isFalling = !isBack && step > FALLS_AT;
  const fallen = isFalling ? step - FALLS_AT : 0;
  const scrolled = step === AT_REST ? SAVED_AT : isBack ? min(56, SAVED_AT + step - BACK_AT) : min(step, PIT_AT);
  const height = round(
    heightOfJump(scrolled, 15, 23, 12) + (isBack ? heightOfJump(scrolled, 44, 55, 13) : 0) - fallen * 3,
  );
  const game = { scrolled, height, isRunnerRed: step !== AT_REST, isRunnerGone: isFalling && step > 54 };
  const brightness = isFalling ? max(0.25, 1 - fallen * 0.08) : 1;
  pen.body({ centreX: SCREEN_X + 28.5, centreY: SCREEN_Y + 21.5, halfWidth: 33, halfHeight: 26, corner: 5 });
  pen.box(SCREEN_X, SCREEN_Y, 58, 44, (x, y, column, row) =>
    paintGameTone(pen, x, y, tinyGameTone(column, row, game), brightness),
  );
}

function drawPicture(pen: Pen, x: number, y: number, scrolled: number, height: number, frame: string): void {
  pen.box(x - 1, y - 1, 31, 24, frame);
  pen.box(x, y, 29, 22, (i, j, column, row) => {
    const tone = tinyGameTone(column * 2, row * 2, { scrolled, height });
    pen.paintLight(i, j, typeof tone === 'number' ? tone : 0);
  });
}

function drawMovingPicture(pen: Pen, wayToList: number): void {
  const fromX = SCREEN_X + 14;
  const fromY = SCREEN_Y + 11;
  const share = easeOut(wayToList);
  const x = fromX + (PICTURES_X - fromX) * share;
  const y = fromY + (pictureY(0) - fromY) * share;
  drawPicture(pen, x, y, SAVED_AT, 0, RED);
}

export const savedMoments: FeatureDrawing = {
  steps: 100,
  draw(pen, step) {
    const isAtRest = step === AT_REST;
    const isBeforeSaving = !isAtRest && step < SAVED_AT;
    const isSaving = step >= SAVED_AT && step < SAVED_AT + MOVE_STEPS;
    const isPicked = step >= PICKED_AT && step < BACK_AT;
    drawScreen(pen, step);
    drawPicture(pen, PICTURES_X, pictureY(1), 2, 0, SHADED_RIM);
    if (!isSaving) drawPicture(pen, PICTURES_X, pictureY(2), 19, 12, SHADED_RIM);
    if (isBeforeSaving) drawPicture(pen, PICTURES_X, pictureY(0), 74, 5, SHADED_RIM);
    else if (!isSaving)
      drawPicture(pen, PICTURES_X, pictureY(0), SAVED_AT, 0, isPicked ? RED : isAtRest ? LIT_RIM : SHADED_RIM);
    if (isSaving) drawMovingPicture(pen, (step - SAVED_AT) / MOVE_STEPS);
    if (isPicked) drawMovingPicture(pen, 1 - (step - PICKED_AT) / MOVE_STEPS);
  },
};
