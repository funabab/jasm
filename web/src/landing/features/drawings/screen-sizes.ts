import type { Pair } from '../../../emulator/player/rotation.ts';
import { AT_REST, DARK, LIT_RIM, RED, SIGN, easeOut } from './pen.ts';
import type { FeatureDrawing, Pen } from './pen.ts';
import { tinyGameTone } from './tiny-game.ts';

const USUAL_SIZE: Pair = [240, 320];
const SIZES_IN_TURN: Pair[] = [USUAL_SIZE, [128, 128], [176, 208], [320, 240], USUAL_SIZE];
const STEPS_PER_SIZE = 16;
const STEPS_TO_CHANGE = 5;
const PIXELS_PER_SQUARE = 7.45;
const PHONE_X = 38;
const SCREEN_CENTRE_Y = 25;
const TEXT_X = 77;
const TIMES_SIGN = '#868686';

const { floor, max, min, round } = Math;

function sizesAt(step: number): { from: Pair; to: Pair; changed: number; isChanging: boolean } {
  const last = SIZES_IN_TURN.length - 1;
  const index = step === AT_REST ? last : min(last, floor(step / STEPS_PER_SIZE));
  const changed = step === AT_REST ? 1 : easeOut((step - index * STEPS_PER_SIZE) / STEPS_TO_CHANGE);
  return {
    from: SIZES_IN_TURN[max(0, index - 1)] ?? USUAL_SIZE,
    to: SIZES_IN_TURN[index] ?? USUAL_SIZE,
    changed,
    isChanging: changed < 0.98 && index > 0,
  };
}

function drawPhone(pen: Pen): void {
  pen.body({ centreX: PHONE_X, centreY: 35.5, halfWidth: 26, halfHeight: 35, corner: 7 });
  pen.box(PHONE_X - 22, 3, 45, 45, DARK);
  for (let row = 0; row < 3; row++)
    for (let column = 0; column < 3; column++) pen.box(PHONE_X - 15 + column * 11, 53 + row * 5, 9, 3, DARK);
}

function drawTimesSign(pen: Pen): void {
  for (let i = 0; i < 5; i++) {
    pen.paint(92 + i, 35 + i, TIMES_SIGN);
    pen.paint(96 - i, 35 + i, TIMES_SIGN);
  }
}

export const screenSizes: FeatureDrawing = {
  steps: 72,
  draw(pen, step) {
    const { from, to, changed, isChanging } = sizesAt(step);
    const width = round((from[0] + (to[0] - from[0]) * changed) / PIXELS_PER_SQUARE);
    const height = round((from[1] + (to[1] - from[1]) * changed) / PIXELS_PER_SQUARE);
    const left = PHONE_X - floor(width / 2);
    const top = SCREEN_CENTRE_Y - floor(height / 2);
    drawPhone(pen);
    pen.box(left - 1, top - 1, width + 2, height + 2, isChanging ? RED : LIT_RIM);
    pen.box(left, top, width, height, (x, y, column, row) => {
      const tone = tinyGameTone(column + 6, row + 40 - height, { scrolled: 28 + max(0, step) });
      pen.paintLight(x, y, typeof tone === 'number' ? tone : 0);
    });
    pen.text(String(to[0]), TEXT_X, 18, SIGN, 3);
    drawTimesSign(pen);
    pen.text(String(to[1]), TEXT_X, 42, SIGN, 3);
  },
};
