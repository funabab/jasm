// The mark, alive: a red block with two pale eyes and, behind it, the two darker shades it leaves.
// It stands as steps and runs as streaks. The trail is four lines, the lower the longer, at rest and
// at full speed: that is the hook of the J. assets/logo.svg is the same at rest.
export const PALE = '#f0e9e5';
export const RED = '#be5c56';
export const NEAR = '#833d38';
export const FAR = '#552a26';
// In squares: the body is 5 x 6, the trail at rest 4 wide. DOT is a square's size in the bars, in px.
export const BODY = 5;
export const TALL = 6;
export const DOT = 3;
const REST = [2, 2, 4, 4];
const RUN: readonly number[][] = [
  [2, 1, 6, 5],
  [1, 2, 5, 7],
  [2, 2, 8, 6],
  [1, 3, 6, 8],
];

/** x, y, width, height and colour. */
export type Square = [x: number, y: number, w: number, h: number, colour: string];
export interface Pose {
  trail?: number;
  n?: number;
  eye?: number;
  lids?: boolean;
  low?: number;
}
/**
 * The squares of one picture as [x, y, w, h, colour], from the body's upper left corner; the trail is at x < 0.
 * `trail`: 0 drawn in, 1 at rest, 2 at full speed. `n` counts the pictures of the run. `eye` moves the eyes.
 */
export function squares({ trail = 1, n = 0, eye = 0, lids = false, low = 0 }: Pose = {}): Square[] {
  const out: Square[] = [];
  const run = RUN[(n >> 1) % RUN.length] ?? REST;
  REST.forEach((rest, i) => {
    const long = Math.round(trail <= 1 ? rest * trail : rest + ((run[i] ?? rest) - rest) * (trail - 1));
    const near = Math.min(long, trail <= 1 ? 2 : Math.max(2, Math.round(long * 0.45)));
    if (long > near) out.push([-long, 2 + i, long - near, 1, FAR]);
    if (near) out.push([-near, 2 + i, near, 1, NEAR]);
  });
  out.push([0, low, BODY, TALL - low, RED]);
  for (const x of [1, 3]) out.push([x + eye, low + (lids ? 2 : 1), 1, lids ? 0.5 : 2 - low / 2, PALE]);
  return out;
}
/** Draws it with the body's upper left corner at x, y, in px of the canvas; `back` turns it round. */
export function paint(g: CanvasRenderingContext2D, x: number, y: number, size: number, pose: Pose, back = false): void {
  for (const [a, b, w, h, colour] of squares(pose)) {
    const l = back ? BODY - a - w : a;
    const x0 = Math.round(x + l * size);
    const y0 = Math.round(y + b * size);
    g.fillStyle = colour;
    g.fillRect(x0, y0, Math.round(x + (l + w) * size) - x0, Math.round(y + (b + h) * size) - y0);
  }
}
/** The trail from one tick to the next: longer the faster it goes. A turn draws it in first. */
export class Trail {
  long = 1;
  back = false;
  /** `by`: how far it went in this tick, in px. True while there is something left to draw. */
  tick(by: number, still = false): boolean {
    if (still) {
      this.long = 1;
      this.back = false;
      return false;
    }
    const back = by < 0;
    if (back !== this.back) {
      this.back = back;
      this.long = 0;
    }
    const goal = by ? 1 + Math.min(1, Math.abs(by) / 12) : 1;
    this.long += (goal - this.long) * 0.35;
    if (Math.abs(goal - this.long) < 0.06) this.long = goal;
    return this.long !== 1;
  }
}
