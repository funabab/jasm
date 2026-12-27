// The controller in the settings: 113 x 73 squares of 3 px, shaded in dots. A button that is pressed is
// red, the one whose row has the focus has a ring. Three bodies: PlayStation, Xbox and Nintendo, whose left
// stick stands where PlayStation has its cross, and for all others one with both sticks low and no
// touchpad. The landing page shows it too (landing/board.ts).
import { brand, inputName } from '../emulator/player/gamepads.ts';
import { h } from './elements.ts';
import { shape } from './button-marks.ts';
import { brush } from './canvas.ts';
import type { Pair } from '../emulator/player/rotation.ts';

/** What paints one square, and in a round piece how far it is from the middle, from 0 to 1. */
type Paint = (x: number, y: number, d: number) => void;
/** A button and where its middle is. */
type Spot = [input: string, x: number, y: number];
export interface PadDrawing {
  el: HTMLCanvasElement;
  press(now: Iterable<string>): void;
  choose(now: string[]): void;
}

const W = 113;
const H = 73;
const MID = 56;
const DOT = 3;
const TONE = ['#1f1f1f', '#2f2f2f', '#3d3d3d', '#4c4c4c', '#5e5e5e'];
const DARK = '#1b1b1b';
const RIM = '#5e5e5e';
const INK = '#c8c8c8';
const RED = '#be5c56';
const DEEP = '#5e2c29';
const RING = '#e6e6e6';
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const { hypot, abs, min, max, floor } = Math;
const box = (x: number, y: number, cx: number, cy: number, w: number, t: number, r: number) => {
  const a = abs(x - cx) - w + r;
  const b = abs(y - cy) - t + r;
  return hypot(max(a, 0), max(b, 0)) + min(max(a, b), 0) - r;
};
const grip = (x: number, y: number, ax: number, ay: number, bx: number, by: number, r: number, s: number) => {
  const t = max(0, min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
  return hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)) - r - t * (s - r);
};
const melt = (a: number, b: number, k: number) => {
  const q = max(k - abs(a - b), 0) / k;
  return min(a, b) - (q * q * k) / 4;
};
const body = (x: number, y: number) => {
  const u = MID - abs(x - MID);
  return melt(
    melt(box(x, y, MID, 29, 36, 15, 7), hypot(u - 23, y - 28) - 16.5, 4),
    grip(u, y, 20, 32, 11.5, 60, 14, 8.5),
    5,
  );
};

/** Draws the controller that calls itself `id`; '' or null for one nobody knows. */
export function drawing(id: string | null): PadDrawing {
  const known = id ?? '';
  const make = brand(known);
  const sony = make === 'PlayStation';
  const level = sony || make === 'Controller';
  const el = h('canvas.pad-drawing', { width: W * DOT, height: H * DOT, 'aria-hidden': 'true' });
  const g = brush(el);
  const cross: Pair = level ? [23, 28] : [40, 43];
  const left: Pair = level ? [40, 43] : [23, 28];
  const right: Pair = [72, 43];
  const face: Pair = [89, 28];
  g.scale(DOT, DOT);
  const put = (x: number, y: number, c: string) => {
    g.fillStyle = c;
    g.fillRect(x, y, 1, 1);
  };
  const shade = (x: number, y: number, v: number) => {
    const f = max(0, min(3.99, v));
    const i = floor(f);
    put(x, y, TONE[f - i > (BAYER[(y & 3) * 4 + (x & 3)]! + 0.5) / 16 ? i + 1 : i]!);
  };
  const hot = (x: number, y: number) => put(x, y, (x + y) & 1 ? DEEP : RED);
  const disc = (cx: number, cy: number, r: number, f: Paint) => {
    for (let y = Math.ceil(cy - r); y <= cy + r; y++)
      for (let x = Math.ceil(cx - r); x <= cx + r; x++) {
        const d = hypot(x - cx, y - cy);
        if (d <= r) f(x, y, d / r);
      }
  };
  const rect = (x: number, y: number, w: number, t: number, f: (x: number, y: number) => void) => {
    for (let j = y; j < y + t; j++) for (let i = x; i < x + w; i++) f(i, j);
  };
  const ring = (cx: number, cy: number, r: number) =>
    disc(cx, cy, r + 1, (x, y, d) => {
      if (d * (r + 1) > r) put(x, y, RING);
    });
  // Which, whether on the right, its middle, half its height and half its width.
  const shoulders: [string, 0 | 1, number, number, number][] = [
    ['b6', 0, 5, 5, 8.5],
    ['b4', 0, 11.5, 3, 11],
    ['b7', 1, 5, 5, 8.5],
    ['b5', 1, 11.5, 3, 11],
  ];
  const around: Spot[] = [
    ['b3', 0, -9],
    ['b1', 9, 0],
    ['b0', 0, 9],
    ['b2', -9, 0],
  ];
  const buttons = around.map(([n, x, y]): Spot => [n, face[0] + x, face[1] + y]);
  const middle: Spot[] = sony
    ? [
        ['b8', 34, 17],
        ['b9', 78, 17],
      ]
    : [
        ['b8', 46, 27],
        ['b9', 66, 27],
      ];
  const arms: Record<string, [number, number, number, number]> = {
    b12: [-2, -9, 5, 7],
    b13: [-2, 3, 5, 7],
    b14: [-9, -2, 7, 5],
    b15: [3, -2, 7, 5],
  };

  function draw(on: Set<string>, at: string[]) {
    g.clearRect(0, 0, W, H);
    for (const [n, far, cy, t, w] of shoulders) {
      const chosen = at.includes(n);
      rect(0, 0, W, 18, (x, y) => {
        const d = box(far ? W - 1 - x : x, y, 24, cy, w, t, 3);
        if (d <= 0) {
          if (on.has(n)) hot(x, y);
          else if (chosen && d > -1.1) put(x, y, RING);
          else shade(x, y, t === 5 ? 1 - y * 0.06 : 2.6 - (y - 8) * 0.25);
        }
      });
    }
    rect(0, 0, W, H, (x, y) => {
      const d = body(x, y);
      if (d > 0) return;
      if (d > -1.1) put(x, y, y < 32 ? RIM : '#262626');
      else shade(x, y, 2.35 - (y - 14) * 0.034);
    });
    if (sony) {
      rect(38, 13, 37, 19, (x, y) => {
        const edge = x === 38 || x === 74 || y === 31;
        if ((edge && y === 31 && x !== 38 + 0 && x !== 74) || (edge && y < 31))
          put(x, y, at.includes('b17') ? RING : '#262626');
        else if (!edge) on.has('b17') ? hot(x, y) : shade(x, y, 1.9 - (y - 13) * 0.03);
      });
      for (let i = 0; i < 4; i++) put(53 + i * 2, 35, DARK);
      for (const [n, x, y] of middle) {
        if (at.includes(n)) rect(x - 2, y - 3, 5, 8, (i, j) => put(i, j, RING));
        rect(x - 1, y - 2, 3, 6, (i, j) => (on.has(n) ? hot(i, j) : put(i, j, DARK)));
      }
    } else
      for (const [n, x, y] of middle) {
        disc(x, y, 2.3, (i, j) => (on.has(n) ? hot(i, j) : put(i, j, DARK)));
        if (at.includes(n)) ring(x, y, 3.3);
      }
    disc(MID, sony ? 43 : 18, sony ? 2.3 : 3.3, (x, y) => (on.has('b16') ? hot(x, y) : put(x, y, DARK)));
    const [cx, cy] = cross;
    if (at.includes('b12'))
      for (const [x, y, w, t] of Object.values(arms))
        rect(cx + x - 1, cy + y - 1, w + 2, t + 2, (i, j) => put(i, j, RING));
    rect(cx - 2, cy - 2, 5, 5, (x, y) => put(x, y, DARK));
    for (const [n, [x, y, w, t]] of Object.entries(arms))
      rect(cx + x, cy + y, w, t, (i, j) => (on.has(n) ? hot(i, j) : put(i, j, DARK)));
    for (const [x, y] of [
      [0, -7],
      [0, 7],
      [-7, 0],
      [7, 0],
    ] as const)
      put(cx + x, cy + y, '#6c6c6c');
    // A stick goes where it is pushed, and is red when it is pressed in.
    for (const [side, n, [x, y]] of [
      ['l', 'b10', left],
      ['r', 'b11', right],
    ] as const) {
      const dx = +on.has(side + '-right') - +on.has(side + '-left');
      const dy = +on.has(side + '-down') - +on.has(side + '-up');
      disc(x, y, 8.4, (i, j) => put(i, j, '#141414'));
      disc(x + dx * 2, y + dy * 2, 6.4, (i, j, d) =>
        on.has(n) || ((dx || dy) && d > 0.82)
          ? hot(i, j)
          : d > 0.82
            ? put(i, j, RIM)
            : shade(i, j, 1.1 + (j - y + 5) * 0.13),
      );
      if (at.includes(n) || at.includes(side + '-up')) ring(x, y, 8.4);
    }
    for (const [n, x, y] of buttons) {
      const hit = on.has(n);
      disc(x, y, 4.3, (i, j) => (hit ? hot(i, j) : put(i, j, DARK)));
      g.fillStyle = hit ? '#ffffff' : INK;
      shape(inputName(n, known))?.forEach((r, j) =>
        [...r].forEach((v, i) => {
          if (v === 'x') g.fillRect(x + 0.5 + ((i - 3.5) * 2) / 3, y + 0.5 + ((j - 3.5) * 2) / 3, 2 / 3, 2 / 3);
        }),
      );
      if (at.includes(n)) ring(x, y, 5.4);
    }
  }
  let on = new Set<string>();
  let at: string[] = [];
  draw(on, at);
  return {
    el,
    /** The inputs that are down. */
    press(now) {
      on = new Set(now);
      draw(on, at);
    },
    /** The inputs of the row that has the focus. */
    choose(now) {
      at = now;
      draw(on, at);
    },
  };
}
