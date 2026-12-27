import { DARK_RED, RED } from './pen.ts';
import type { Pen } from './pen.ts';

type Tone = number | 'eye' | 'body' | 'trail';
interface TinyGame {
  scrolled: number;
  height?: number;
  isRunnerRed?: boolean;
  isRunnerGone?: boolean;
}

const EYE = '#f0e6e4';
const GROUND = 35;
const RUNNER_LEFT = 12;
const RUNNER_RIGHT = 18;
const TRAIL_LEFT = 9;
const PIT_LEFT = 106;
const PIT_RIGHT = 120;
const LOW_BLOCK = 50;
const HIGH_BLOCK = 150;

const { abs, hypot, sin, PI } = Math;

function backgroundTone(x: number, y: number, scrolled: number): number {
  const worldX = x + scrolled * 2;
  const isPit = worldX >= PIT_LEFT && worldX < PIT_RIGHT;
  if (y >= GROUND) return isPit ? 0 : y === GROUND ? 3.4 : 1.7 - (y - GROUND) * 0.12;
  const isLowBlock = abs(worldX - LOW_BLOCK) < 4 && y >= 29;
  const isHighBlock = abs(worldX - HIGH_BLOCK) < 4 && y >= 27;
  if (isLowBlock || isHighBlock) return (y === 29 && worldX < 60) || y === 27 ? 3.4 : 2.5;
  const hillTop = 26 + 5 * sin((x + scrolled) / 9) + 3 * sin((x + scrolled) / 5);
  if (y > hillTop) return 0.95;
  const isMoon = hypot(x - 44, y - 10) < 5.5;
  return isMoon ? 3 : 0.25 + y * 0.012;
}

export function tinyGameTone(
  x: number,
  y: number,
  { scrolled, height = 0, isRunnerRed = false, isRunnerGone = false }: TinyGame,
): Tone {
  const feet = GROUND - height;
  if (!isRunnerGone && y < feet) {
    const isBody = x >= RUNNER_LEFT && x < RUNNER_RIGHT && y >= feet - 5;
    if (isBody && (x === 14 || x === 16) && y === feet - 4) return 'eye';
    if (isBody) return isRunnerRed ? 'body' : 4;
    const isTrail = x >= TRAIL_LEFT && x < RUNNER_LEFT && y >= feet - 3;
    if (isTrail) return isRunnerRed ? 'trail' : 2.4;
  }
  return backgroundTone(x, y, scrolled);
}

export function paintGameTone(pen: Pen, x: number, y: number, tone: Tone, brightness = 1): void {
  if (tone === 'body') pen.paint(x, y, RED);
  else if (tone === 'trail') pen.paint(x, y, DARK_RED);
  else if (tone === 'eye') pen.paint(x, y, EYE);
  else pen.paintLight(x, y, tone * brightness);
}

export const heightOfJump = (step: number, from: number, to: number, highest: number): number =>
  step > from && step < to ? highest * sin(((step - from) / (to - from)) * PI) : 0;
