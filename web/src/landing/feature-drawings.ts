// The features' six drawings, each 120 x 72 squares, in the greys and the 4 x 4 pattern of the controller
// (play/drawing.ts); red is only what is active. `ART[name]` is `{ time, draw(pen, t) }`: t counts steps of
// 83 ms up to `time`, and -1 is the drawing at rest, which is all that reduced motion shows.
export const W = 120;
export const H = 72;
const TONE = ['#1f1f1f', '#2f2f2f', '#3d3d3d', '#4c4c4c', '#5e5e5e'];
const LIGHT = ['#161616', '#303030', '#565656', '#868686', '#b4b4b4'];
const DARK = '#1b1b1b';
const RIM = '#5e5e5e';
const LOW = '#262626';
const INK = '#c8c8c8';
const RING = '#e6e6e6';
const RED = '#be5c56';
const DEEP = '#5e2c29';
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const { hypot, abs, min, max, floor, round, sin, cos, PI } = Math;
const box = (x: number, y: number, cx: number, cy: number, w: number, t: number, r: number) => {
  const a = abs(x - cx) - w + r;
  const b = abs(y - cy) - t + r;
  return hypot(max(a, 0), max(b, 0)) + min(max(a, b), 0) - r;
};
const clamp = (v: number, a = 0, b = 1) => min(b, max(a, v));
const ease = (t: number) => 1 - (1 - clamp(t)) ** 3;
const FONT: Record<string, string> = {
  0: '111101101101111',
  1: '010110010010111',
  2: '111001111100111',
  3: '111001111001111',
  4: '101101111001001',
  6: '111100111101111',
  7: '111001010010010',
  8: '111101111101111',
  J: '001001001101111',
  A: '010101111101101',
  R: '110101110101101',
  x: '000101010101000',
};

/** What fills a square at x, y: a colour, or what draws it, told also how far into the rectangle it is. */
type Fill = string | ((x: number, y: number, a: number, b: number) => void);
export interface Pen {
  put: (x: number, y: number, c: string) => void;
  shade: (x: number, y: number, v: number) => void;
  light: (x: number, y: number, v: number) => void;
  hot: (x: number, y: number) => void;
  rect: (x: number, y: number, w: number, t: number, f: Fill) => void;
  solid: (cx: number, cy: number, w: number, t: number, r: number, v?: number, fall?: number) => void;
  word: (s: string, x: number, y: number, c: string, k?: number) => void;
}
export interface Art {
  time: number;
  draw: (p: Pen, t: number) => void;
}
/** What the drawings are drawn with, on a canvas scaled to its squares. */
export function pen(g: CanvasRenderingContext2D): Pen {
  const put = (x: number, y: number, c: string) => {
    g.fillStyle = c;
    g.fillRect(x, y, 1, 1);
  };
  const tone = (x: number, y: number, v: number, T: readonly string[]) => {
    const f = clamp(v, 0, 3.99);
    const i = floor(f);
    put(x, y, T[f - i > (BAYER[(y & 3) * 4 + (x & 3)]! + 0.5) / 16 ? i + 1 : i]!);
  };
  const shade = (x: number, y: number, v: number) => tone(x, y, v, TONE);
  const light = (x: number, y: number, v: number) => tone(x, y, v, LIGHT);
  const hot = (x: number, y: number) => put(x, y, (x + y) & 1 ? DEEP : RED);
  const rect = (x: number, y: number, w: number, t: number, f: Fill) => {
    x = round(x);
    y = round(y);
    for (let j = y; j < y + t; j++)
      for (let i = x; i < x + w; i++) typeof f === 'string' ? put(i, j, f) : f(i, j, i - x, j - y);
  };
  /** A body: light from above, a rim, darker towards its foot. */
  const solid = (cx: number, cy: number, w: number, t: number, r: number, v = 2.4, fall = 0.034) => {
    for (let y = floor(cy - t); y <= cy + t; y++)
      for (let x = floor(cx - w); x <= cx + w; x++) {
        const d = box(x, y, cx, cy, w, t, r);
        if (d > 0) continue;
        if (d > -1.1) put(x, y, y < cy ? RIM : LOW);
        else shade(x, y, v - (y - cy + t) * fall);
      }
  };
  const word = (s: string, x: number, y: number, c: string, k = 1) =>
    [...s].forEach((ch, n) =>
      [...(FONT[ch] ?? '')].forEach((v, i) => {
        if (v === '1') rect(x + (n * 4 + (i % 3)) * k, y + floor(i / 3) * k, k, k, c);
      }),
    );
  return { put, shade, light, hot, rect, solid, word };
}
/** The game on the small screens: the runner of the mark, blocks and a gap. `s` steps on, 58 x 44. */
function run(x: number, y: number, s: number, up: number, red: boolean, lost = false): number | 'eye' | 'red' | 'deep' {
  const wx = x + s * 2;
  const foot = 35 - up;
  if (x >= 12 && x < 18 && y >= foot - 5 && y < foot && !lost)
    return (x === 14 || x === 16) && y === foot - 4 ? 'eye' : red ? 'red' : 4;
  if (x >= 9 && x < 12 && y >= foot - 3 && y < foot && !lost) return red ? 'deep' : 2.4;
  const gap = wx >= 106 && wx < 120;
  if (y >= 35) return gap ? 0 : y === 35 ? 3.4 : 1.7 - (y - 35) * 0.12;
  if ((abs(wx - 50) < 4 && y >= 29) || (abs(wx - 150) < 4 && y >= 27))
    return (y === 29 && wx < 60) || y === 27 ? 3.4 : 2.5;
  const hill = 26 + 5 * sin((x + s) / 9) + 3 * sin((x + s) / 5);
  if (y > hill) return 0.95;
  if (hypot(x - 44, y - 10) < 5.5) return 3;
  return 0.25 + y * 0.012;
}
const leap = (s: number, a: number, b: number, h: number) => (s > a && s < b ? h * sin(((s - a) / (b - a)) * PI) : 0);

export const ART: Record<string, Art> = {
  // A moment is kept, the runner falls into the gap, and the picture brings the game back.
  saves: {
    time: 100,
    draw(p, t) {
      const X = 9;
      const Y = 14;
      const back = t >= 66;
      const s = t < 0 ? 26 : back ? min(56, 26 + t - 66) : min(t, 52);
      const fell = !back && t > 48;
      const up = round(leap(s, 15, 23, 12) + (back ? leap(s, 44, 55, 13) : 0) - (fell ? (t - 48) * 3 : 0));
      const taking = t >= 26 && t < 34;
      const giving = t >= 58 && t < 66;
      p.solid(X + 28.5, Y + 21.5, 33, 26, 5);
      p.rect(X, Y, 58, 44, (i, j, x, y) => {
        const v = run(x, y, s, up, t >= 0, fell && t > 54);
        if (v === 'red') p.put(i, j, RED);
        else if (v === 'deep') p.put(i, j, DEEP);
        else if (v === 'eye') p.put(i, j, '#f0e6e4');
        else p.light(i, j, fell ? v * max(0.25, 1 - (t - 48) * 0.08) : v);
      });
      const small = (x: number, y: number, at: number, high: number, c: string) => {
        p.rect(x - 1, y - 1, 31, 24, c);
        p.rect(x, y, 29, 22, (i, j, a, b) => {
          const v = run(a * 2, b * 2, at, high, false);
          p.light(i, j, v === 'eye' ? 0 : typeof v === 'number' ? v : 3);
        });
      };
      const down = t < 0 || t >= 34 ? 1 : t < 26 ? 0 : (t - 26) / 8;
      const row = (n: number) => 1 + n * 24;
      small(84, row(1), 2, 0, LOW);
      if (down > 0.9 || t < 26) small(84, row(2), 19, 12, LOW);
      if (t < 26 && t >= 0) small(84, row(0), 74, 5, LOW);
      if (t < 0 || t >= 34) small(84, row(0), 26, 0, t < 0 || giving ? (giving ? RED : RIM) : LOW);
      if (taking || giving) {
        const f = ease(taking ? (t - 26) / 8 : 1 - (t - 58) / 8);
        small(X + 14 + (84 - X - 14) * f, Y + 11 + (1 - Y - 11) * f, 26, 0, RED);
      }
    },
  },
  // The screen takes the size each game was made for.
  size: {
    time: 72,
    draw(p, t) {
      const last = [240, 320] as const;
      const S = [last, [128, 128], [176, 208], [320, 240], last] as const;
      const n = t < 0 ? 4 : min(4, floor(t / 16));
      const f = t < 0 ? 1 : ease((t - n * 16) / 5);
      const a = S[max(0, n - 1)] ?? last;
      const b = S[n] ?? last;
      const w = round((a[0] + (b[0] - a[0]) * f) / 7.45);
      const h = round((a[1] + (b[1] - a[1]) * f) / 7.45);
      const cx = 38;
      const cy = 25;
      const moving = t >= 0 && f < 0.98 && n > 0;
      p.solid(cx, 35.5, 26, 35, 7);
      p.rect(cx - 22, 3, 45, 45, DARK);
      const x0 = cx - floor(w / 2);
      const y0 = cy - floor(h / 2);
      p.rect(x0 - 1, y0 - 1, w + 2, h + 2, moving ? RED : RIM);
      p.rect(x0, y0, w, h, (i, j, x, y) => {
        const v = run(x + 6, y + 40 - h, 28 + max(0, t), 0, false);
        p.light(i, j, typeof v === 'number' ? v : 0);
      });
      for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) p.rect(cx - 15 + c * 11, 53 + r * 5, 9, 3, DARK);
      p.word(String(b[0]), 77, 18, INK, 3);
      for (let k = 0; k < 5; k++) {
        p.put(92 + k, 35 + k, '#868686');
        p.put(96 - k, 35 + k, '#868686');
      }
      p.word(String(b[1]), 77, 42, INK, 3);
    },
  },
  // A car out of triangles, turned once.
  solid: {
    time: 74,
    draw(p, t) {
      car(p, t < 0 ? 0.72 : 0.72 + ease(t / 74) * 2 * PI);
    },
  },
  // A bar, a flip and a slider, one after the other.
  phones: {
    time: 78,
    draw(p, t) {
      const on = t < 0 ? -1 : floor(t / 26);
      const u = t < 0 ? 0 : t % 26;
      const screen = (x: number, y: number, w: number, h: number, n: number) =>
        p.rect(x, y, w, h, (i, j, a, b) => {
          const lit = on === n;
          if (!lit) return p.light(i, j, t < 0 ? 0.5 + (b / h) * 1.1 : 0.25);
          const v = run(a + 6, b + 38 - h, 26 + u, round(leap(26 + u, 32, 41, 8)), true);
          v === 'red'
            ? p.put(i, j, RED)
            : v === 'deep'
              ? p.put(i, j, DEEP)
              : v === 'eye'
                ? p.put(i, j, '#f0e6e4')
                : p.light(i, j, v);
        });
      const keys = (x: number, y: number, rows: number, n: number, w = 5, gap = 7) => {
        for (let r = 0; r < rows; r++)
          for (let c = 0; c < 3; c++) {
            const hit = on === n && u > 4 && (floor(u / 2) * 5 + 3) % (rows * 3) === r * 3 + c;
            p.rect(x + c * gap, y + r * 5, w, 3, hit ? p.hot : DARK);
          }
      };
      p.solid(20, 36, 12, 32, 6, 3.2);
      screen(11, 10, 19, 22, 0);
      p.rect(17, 36, 7, 5, DARK);
      p.put(20, 38, '#6c6c6c');
      keys(11, 45, 4, 0);
      const open = on === 1 ? ease(u / 6) : 1;
      const tall = max(2, round(30 * open)); // the flip
      p.solid(60, 53, 14, 16, 5, 3);
      p.rect(56, 41, 9, 5, DARK);
      keys(50, 49, 4, 1, 6, 8);
      p.solid(60, 36 - tall / 2, 14, tall / 2 + 0.5, min(5, tall / 2), 3.4);
      if (tall > 12) screen(50, 36 - tall + 4, 21, tall - 8, 1);
      p.rect(48, 35, 25, 3, (i, j) => p.shade(i, j, j === 35 ? 3.6 : 1));
      const slid = on === 2 ? round(16 * ease(u / 6)) : 16; // the slider
      p.solid(100, 50, 13, 17, 5, 2.4);
      keys(90, 52, 3, 2, 6, 8);
      p.solid(100, 42 - slid, 13, 22, 5, 3.3);
      screen(90, 24 - slid, 21, 26, 2);
      p.rect(95, 53 - slid, 11, 7, DARK);
      p.put(100, 56 - slid, '#6c6c6c');
    },
  },
  // Files fall into a folder.
  files: {
    time: 52,
    draw(p, t) {
      const fall = (at: number) => {
        if (t < 0) return 0;
        const u = (t - at) / 9;
        return u <= 0 ? 80 : u < 1 ? 60 * (1 - u * u) : max(0, 5 * sin(clamp((u - 1) / 0.5) * PI));
      };
      const hit = [4, 15, 27].some((at) => t - at >= 9 && t - at < 12);
      const low = hit ? 2 : 0;
      p.solid(43, 29, 14, 9, 3, 2, 0.05);
      p.rect(29, 25, 63, 40, (i, j, _x, y) => p.shade(i, j, 1.4 - y * 0.02));
      const file = (x: number, y: number, main: boolean) => {
        const w = 27;
        p.rect(x, y, w, 36, (i, j, a, b) => {
          if (a - b > w - 8) return;
          if (a - b === w - 8 || a === 0 || b === 0) return p.put(i, j, '#e0e0e0');
          a - b > w - 13 && a > w - 8 + 0 && b < 7 && a - b > w - 14
            ? p.light(i, j, 2.3)
            : p.light(i, j, (main ? 3.9 : 2.9) - b * 0.02);
        });
        if (main) p.word('JAR', x + 3, y + 11, '#a8433d', 2);
      };
      file(33, 13 - fall(4), false);
      file(61, 15 - fall(15), false);
      file(47, 5 - fall(27), true);
      p.rect(26, 38 + low, 69, 30 - low, (i, j, x, y) => {
        const c = min(x, 68 - x) + min(y, 29 - low - y);
        if (c < 2) return;
        y === 0 || (c === 2 && y < 3) ? p.put(i, j, '#7a7a7a') : p.shade(i, j, 3.5 - y * 0.06);
      });
    },
  },
  // The bars go out one after the other; the game does not notice.
  offline: {
    time: 66,
    draw(p, t) {
      const k = t < 0 ? 58 : t;
      const out = t < 0 ? 4 : clamp(floor((t - 14) / 6), 0, 4);
      const X = 8;
      const Y = 13;
      const w = 58;
      const h = 44;
      p.solid(X + 28.5, Y + 21.5, 33, 26, 5);
      const way = (v: number, n: number) => {
        v = ((v % (2 * n)) + 2 * n) % (2 * n);
        return v < n ? v : 2 * n - v;
      };
      const bx = way(20 + k * 2, w - 3);
      const by = 12 + way(18 + k * 2, 26);
      const px = clamp(bx - 5, 0, w - 13);
      p.rect(X, Y, w, h, (i, j, x, y) => {
        if (x >= bx && x < bx + 3 && y >= by && y < by + 3) return p.put(i, j, t < 0 ? RING : RED);
        if (y >= 40 && y < 42 && x >= px && x < px + 13) return p.put(i, j, INK);
        const c = floor(x / 10);
        const r = floor((y - 3) / 4);
        if (y >= 3 && r < 3 && x % 10 && (y - 3) % 4 && x < 58 && (c * 7 + r * 5) % 11 > 1 + floor(k / 22))
          return p.light(i, j, 3.6 - r * 0.8);
        p.light(i, j, 0.2 + y * 0.008);
      });
      for (let n = 0; n < 4; n++) {
        const tall = 9 + n * 9;
        const dead = n >= 4 - out;
        p.rect(78 + n * 9, 54 - tall, 7, tall, (i, j, x, y) =>
          dead
            ? x === 0 || y === 0 || x === 6 || y === tall - 1
              ? p.put(i, j, '#4c4c4c')
              : 0
            : p.light(i, j, 4 - y * 0.03),
        );
      }
      if (out === 4)
        for (let n = 0; n < 9; n++) {
          p.rect(78 + n, 16 + n, 2, 1, RED);
          p.rect(78 + n, 24 - n, 2, 1, RED);
        }
    },
  },
};
// ---- the car: corners in x (width), y (height), z (length)
type Point = readonly [x: number, y: number, z: number];
type Part = 'body' | 'glass' | 'tail' | 'lamp' | 'tyre' | 'hub';
/** A corner on the canvas: where, how near, and where it is in space. */
type Corner = readonly [x: number, y: number, near: number, at: Point];
const less = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const car = (() => {
  const Q: [part: Part, a: Point, b: Point, c: Point, d: Point][] = [];
  const q = (v: Part, a: Point, b: Point, c: Point, d: Point) => Q.push([v, a, b, c, d]);
  for (const s of [-1, 1]) {
    q('body', [10 * s, 3, -23], [10 * s, 9, -23], [10 * s, 10.5, -13], [10 * s, 3, -13]);
    q('body', [10 * s, 3, -13], [10 * s, 10.5, -13], [10 * s, 10.5, 11], [10 * s, 3, 11]);
    q('body', [10 * s, 3, 11], [10 * s, 10.5, 11], [10 * s, 8, 23], [10 * s, 3, 23]);
    q('glass', [10 * s, 10.5, -13], [7.5 * s, 16.5, -7], [7.5 * s, 16.5, 4], [10 * s, 10.5, 11]);
    q('tail', [9 * s, 6, -23.2], [9 * s, 8.4, -23.2], [4.5 * s, 8.4, -23.2], [4.5 * s, 6, -23.2]);
    q('lamp', [9 * s, 5.2, 23.2], [9 * s, 7.4, 23.2], [5 * s, 7.4, 23.2], [5 * s, 5.2, 23.2]);
    for (const z of [-14, 14])
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * 2 * PI;
        const b = ((i + 1) / 10) * 2 * PI;
        const P = (r: number, k: number, x: number): Point => [x * s, 4 + r * sin(k), z + r * cos(k)];
        q('tyre', P(4.8, a, 10.6), P(4.8, b, 10.6), P(2.2, b, 10.6), P(2.2, a, 10.6));
        q('hub', P(2.2, a, 10.6), P(2.2, b, 10.6), P(0, b, 10.6), P(0, a, 10.6));
        q('tyre', P(4.8, a, 7), P(4.8, b, 7), P(4.8, b, 10.6), P(4.8, a, 10.6));
      }
  }
  const across = (v: Part, y0: number, z0: number, w0: number, y1: number, z1: number, w1: number) =>
    q(v, [-w0, y0, z0], [-w1, y1, z1], [w1, y1, z1], [w0, y0, z0]);
  across('body', 3, -23, 10, 9, -23, 10);
  across('body', 9, -23, 10, 10.5, -13, 10);
  across('glass', 10.5, -13, 10, 16.5, -7, 7.5);
  across('body', 16.5, -7, 7.5, 16.5, 4, 7.5);
  across('glass', 16.5, 4, 7.5, 10.5, 11, 10);
  across('body', 10.5, 11, 10, 8, 23, 10);
  across('body', 8, 23, 10, 3, 23, 10);
  // A wing.
  q('body', [-10, 14, -23], [-10, 14, -18.5], [10, 14, -18.5], [10, 14, -23]);
  for (const x of [-7, 7]) q('body', [x, 9, -22], [x, 14, -22], [x, 14, -20], [x, 9, -20]);
  const tilt = 0.42;
  const L: Point = [0.35, 0.86, 0.37];
  return (p: Pen, turn: number) => {
    const near = new Float32Array(W * H).fill(-1e9);
    const ct = cos(turn);
    const st = sin(turn);
    const cu = cos(tilt);
    const su = sin(tilt);
    const place = ([x, y, z]: Point): Corner => {
      const X = x * ct + z * st;
      const Z = -x * st + z * ct;
      const Y = (y - 7) * cu - Z * su;
      const D = (y - 7) * su + Z * cu;
      const k = (150 / (92 - D)) * 1.16;
      return [60 + X * k, 35 - Y * k, D, [X, y, Z]];
    };
    // The ground: a disc of dots that thins out, dark under the car.
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const d = hypot((x - 60) / 56, (y - 45) / 23);
        if (d < 1) p.shade(x, y, 1.5 * (1 - d));
      }
    for (const [v, ...c] of Q) {
      const P = [place(c[0]), place(c[1]), place(c[2]), place(c[3])] as const;
      const a = P[0][3];
      const d = P[3][3];
      const e = less(P[1][3], a);
      const f = less(hypot(...less(d, a)) ? d : P[2][3], a);
      let n: Point = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
      const l = hypot(...n) || 1;
      n = [n[0] / l, n[1] / l, n[2] / l];
      if (n[1] * su + n[2] * cu < 0) n = [-n[0], -n[1], -n[2]];
      const lit = max(0, n[0] * L[0] + n[1] * L[1] + n[2] * L[2]);
      for (const T of [
        [P[0], P[1], P[2]],
        [P[0], P[2], P[3]],
      ] as const) {
        const [A, B, C] = T;
        const area = (B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1]);
        if (abs(area) < 1.5) continue;
        for (let y = max(0, floor(min(A[1], B[1], C[1]))); y <= min(H - 1, max(A[1], B[1], C[1])); y++)
          for (let x = max(0, floor(min(A[0], B[0], C[0]))); x <= min(W - 1, max(A[0], B[0], C[0])); x++) {
            const u = ((x - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (y - A[1])) / area;
            const w = ((B[0] - A[0]) * (y - A[1]) - (x - A[0]) * (B[1] - A[1])) / area;
            if (u < -0.01 || w < -0.01 || u + w > 1.01) continue;
            const D = A[2] + u * (B[2] - A[2]) + w * (C[2] - A[2]) + (v === 'body' || v === 'glass' ? 0 : 0.3);
            if (D <= near[y * W + x]!) continue;
            near[y * W + x] = D;
            v === 'tail'
              ? p.put(x, y, RED)
              : v === 'lamp'
                ? p.put(x, y, RING)
                : v === 'tyre'
                  ? p.put(x, y, '#121212')
                  : v === 'hub'
                    ? p.light(x, y, 2.6)
                    : v === 'glass'
                      ? p.light(x, y, 0.3 + lit * 1.1)
                      : p.light(x, y, 1.3 + lit * 2.7);
          }
      }
    }
  };
})();
