export type Square = [x: number, y: number, width: number, height: number, colour: string];
export interface RunnerPose {
  trailLength?: number;
  frame?: number;
  eyeShift?: number;
  eyesClosed?: boolean;
  crouch?: number;
}

export const EYE_COLOUR = '#f0e9e5';
export const BODY_COLOUR = '#be5c56';
export const NEAR_TRAIL_COLOUR = '#833d38';
export const FAR_TRAIL_COLOUR = '#552a26';
export const BODY_WIDTH = 5;
export const BODY_HEIGHT = 6;
export const SQUARE_SIZE = 3;

const TRAIL_AT_REST = [2, 2, 4, 4];
const TRAIL_AT_FULL_SPEED: readonly number[][] = [
  [2, 1, 6, 5],
  [1, 2, 5, 7],
  [2, 2, 8, 6],
  [1, 3, 6, 8],
];
const TRAIL_TOP = 2;
const EYE_COLUMNS = [1, 3];
const FULL_SPEED_PX_PER_TICK = 12;

export function runnerSquares({
  trailLength = 1,
  frame = 0,
  eyeShift = 0,
  eyesClosed = false,
  crouch = 0,
}: RunnerPose = {}): Square[] {
  const squares: Square[] = [];
  const running = TRAIL_AT_FULL_SPEED[(frame >> 1) % TRAIL_AT_FULL_SPEED.length] ?? TRAIL_AT_REST;
  TRAIL_AT_REST.forEach((resting, i) => {
    const y = TRAIL_TOP + i;
    const length = Math.round(
      trailLength <= 1 ? resting * trailLength : resting + ((running[i] ?? resting) - resting) * (trailLength - 1),
    );
    const near = Math.min(length, trailLength <= 1 ? 2 : Math.max(2, Math.round(length * 0.45)));
    if (length > near) squares.push([-length, y, length - near, 1, FAR_TRAIL_COLOUR]);
    if (near) squares.push([-near, y, near, 1, NEAR_TRAIL_COLOUR]);
  });
  squares.push([0, crouch, BODY_WIDTH, BODY_HEIGHT - crouch, BODY_COLOUR]);
  const eyeTop = crouch + (eyesClosed ? 2 : 1);
  const eyeHeight = eyesClosed ? 0.5 : 2 - crouch / 2;
  for (const x of EYE_COLUMNS) squares.push([x + eyeShift, eyeTop, 1, eyeHeight, EYE_COLOUR]);
  return squares;
}

export function drawRunner(
  context: CanvasRenderingContext2D,
  bodyLeft: number,
  bodyTop: number,
  squareSize: number,
  pose: RunnerPose,
  isReversed = false,
): void {
  for (const [x, y, width, height, colour] of runnerSquares(pose)) {
    const column = isReversed ? BODY_WIDTH - x - width : x;
    const left = Math.round(bodyLeft + column * squareSize);
    const top = Math.round(bodyTop + y * squareSize);
    const right = Math.round(bodyLeft + (column + width) * squareSize);
    const bottom = Math.round(bodyTop + (y + height) * squareSize);
    context.fillStyle = colour;
    context.fillRect(left, top, right - left, bottom - top);
  }
}

export class RunnerTrail {
  length = 1;
  isReversed = false;

  advance(movedPx: number, isStill = false): boolean {
    if (isStill) {
      this.length = 1;
      this.isReversed = false;
      return false;
    }
    const isReversed = movedPx < 0;
    if (isReversed !== this.isReversed) {
      this.isReversed = isReversed;
      this.length = 0;
    }
    const target = movedPx ? 1 + Math.min(1, Math.abs(movedPx) / FULL_SPEED_PX_PER_TICK) : 1;
    this.length += (target - this.length) * 0.35;
    if (Math.abs(target - this.length) < 0.06) this.length = target;
    return this.length !== 1;
  }
}
