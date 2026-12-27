import { BODY_COLOUR, SQUARE_SIZE, drawRunner } from '../../shared/runner.ts';
import type { RunnerPose, RunnerTrail } from '../../shared/runner.ts';
import { DOT_PX, RUNNER_HEIGHT, RUNNER_WIDTH } from './bar-layout.ts';
import type { BarLayout } from './bar-layout.ts';
import { CROUCH_STEPS, STEPS_UNTIL_INSIDE } from './leap.ts';

export interface BarRunner {
  x: number;
  frame: number;
  look: number;
  leapStep: number;
  isMoving: boolean;
  areEyesClosed: boolean;
  trail: RunnerTrail;
}

const DOT_SPACING = 7;
const EATEN_DOT_COLOUR = '#333333';
const FRESH_DOT_COLOUR = '#707070';
const HOP_HEIGHT = 10;
const HOP_LEAD = 7;
const HOP_RISE_DOTS = 8;
const TRAIL_DOTS_PER_LENGTH = 5;
const LEAP_HEIGHT = 45;
const EYE_SHIFT_WHILE_RUNNING = 2 / 3;
const SPLASH_STEPS = 6;
const SPLASH_GRAVITY = 0.42;
const SPLASH_DROPS: readonly (readonly [offset: number, speed: number])[] = [
  [-13, 2.1],
  [-6, 2.9],
  [1, 2.4],
  [8, 3],
  [14, 2],
];

function drawDots(context: CanvasRenderingContext2D, { trails, middleRow }: BarLayout, eatenUpTo: number): void {
  for (const [from, to] of trails) {
    const room = to - from - 2;
    const count = Math.max(0, Math.floor(room / DOT_SPACING) + 1);
    const first = from + Math.floor((room - (count - 1) * DOT_SPACING) / 2);
    for (let i = 0; i < count; i++) {
      const x = first + i * DOT_SPACING;
      const isEaten = x + 1 < eatenUpTo;
      const size = isEaten ? 1 : 2;
      context.fillStyle = isEaten ? EATEN_DOT_COLOUR : FRESH_DOT_COLOUR;
      context.fillRect(x, middleRow - 1, size, size);
    }
  }
}

function drawSplash(context: CanvasRenderingContext2D, { buttonMiddle, buttonTop }: BarLayout, step: number): void {
  if (step >= SPLASH_STEPS) return;
  context.fillStyle = BODY_COLOUR;
  for (const [offset, speed] of SPLASH_DROPS) {
    const y = Math.round(buttonTop - speed * step + SPLASH_GRAVITY * step * step);
    if (y < buttonTop) context.fillRect(buttonMiddle + offset + Math.round((offset * step) / 9), y, 2, 2);
  }
}

function heightOfHop({ names }: BarLayout, middle: number, trail: RunnerTrail): number {
  const trailDots = TRAIL_DOTS_PER_LENGTH * trail.length;
  let height = 0;
  for (const [i, [left, right]] of names.entries()) {
    const start = left - HOP_LEAD - (trail.isReversed && i ? trailDots : 0);
    const end = right + HOP_LEAD + (trail.isReversed ? 0 : trailDots);
    const inside = Math.min(middle - start, end - middle) / HOP_RISE_DOTS;
    if (inside > 0) height = Math.round(HOP_HEIGHT * Math.sin((Math.min(1, inside) * Math.PI) / 2));
  }
  return height;
}

export function drawBar(context: CanvasRenderingContext2D, layout: BarLayout, runner: BarRunner): void {
  const { x, frame, look, leapStep, isMoving, areEyesClosed, trail } = runner;
  const middle = x + RUNNER_WIDTH / 2;
  context.setTransform(DOT_PX, 0, 0, DOT_PX, 0, 0);
  context.clearRect(0, 0, layout.columns, layout.rows);
  drawDots(context, layout, leapStep ? layout.columns : middle);
  if (leapStep > STEPS_UNTIL_INSIDE) {
    drawSplash(context, layout, leapStep - STEPS_UNTIL_INSIDE);
    return;
  }
  const standingTop = layout.middleRow - RUNNER_HEIGHT / 2;
  let left = x;
  let top = standingTop;
  let pose: RunnerPose;
  if (leapStep) {
    const flown = Math.max(0, (leapStep - CROUCH_STEPS) / (STEPS_UNTIL_INSIDE - CROUCH_STEPS));
    left = x + flown * (layout.buttonMiddle - RUNNER_WIDTH / 2 - x);
    top = standingTop - LEAP_HEIGHT * flown * (1 - flown);
    pose = {
      trailLength: flown ? 2 : 0.5,
      frame: leapStep,
      eyeShift: EYE_SHIFT_WHILE_RUNNING,
      crouch: flown ? 0 : 1,
    };
  } else {
    const hop = heightOfHop(layout, middle, trail);
    const isStrideUp = isMoving && trail.length > 1 && frame % 4 > 1;
    top = standingTop - (hop || (isStrideUp ? 1 : 0));
    pose = {
      trailLength: trail.length,
      frame,
      eyeShift: look * (isMoving ? EYE_SHIFT_WHILE_RUNNING : 1),
      eyesClosed: areEyesClosed,
    };
  }
  context.setTransform(1, 0, 0, 1, 0, 0);
  drawRunner(context, Math.round(left * DOT_PX), Math.round(top * DOT_PX), SQUARE_SIZE, pose, trail.isReversed);
}
