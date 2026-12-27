// Covers for games nobody has a picture of yet: a small poster in greys with the game's name in
// pixel letters, made from its title, so the same game always has the same one.
import { FACES, measure } from './cover-fonts.ts';
import type { Face } from './cover-fonts.ts';
import { getContext2d } from '../../shared/canvas.ts';
import { turnedSize } from '../../emulator/player/rotation.ts';
import type { Pair, Turn } from '../../emulator/player/rotation.ts';

/** What a cover is made from. A game of the list whose page has not come yet has no name. */
export interface Facts {
  title?: string;
  maker?: string;
  screen?: string;
  turn?: Turn;
}
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
let c: CanvasRenderingContext2D;
let R: () => number;
const round = Math.round;
const abs = Math.abs;
const floor = Math.floor;
const min = Math.min;
const max = Math.max;
export function hash(s: string): number {
  let v = 2166136261;
  for (const a of s) v = Math.imul(v ^ a.charCodeAt(0), 16777619);
  v ^= v >>> 13;
  v = Math.imul(v, 0x5bd1e995);
  v ^= v >>> 15;
  return v >>> 0;
}
function seed(v: number) {
  R = () => (v = (Math.imul(v, 1664525) + 1013904223) >>> 0) / 4294967296;
}
const rand = (a: number, most: number) => a + floor(R() * (most - a + 1));
function sheet(canvas: HTMLCanvasElement, w: number, h: number) {
  canvas.width = w;
  canvas.height = h;
  c = getContext2d(canvas);
  c.imageSmoothingEnabled = false;
}
function b(x: number, y: number, w: number, h: number, k: string) {
  if (w <= 0 || h <= 0) return;
  c.fillStyle = k;
  c.fillRect(round(x), round(y), round(w), round(h));
}
export const RAMP = [23, 36, 52, 72, 98, 128, 160, 194, 228];
export const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
function p(x: number, y: number, k: string) {
  b(x, y, 1, 1, k);
}
function l(x: number, y: number, u: number, v: number, k: string, sag = 0) {
  const n = max(abs(x - u), abs(y - v), 1);
  for (let j = 0; j <= n; j++) {
    const a = j / n;
    p(x + (u - x) * a, y + (v - y) * a + 4 * sag * a * (1 - a), k);
  }
}
function oval(x: number, y: number, w: number, h: number, k: string) {
  for (let n = -h; n <= h; n++) {
    const d = round(w * Math.sqrt(1 - (n / (h + 0.2)) ** 2));
    b(x - d, y + n, 2 * d + 1, 1, k);
  }
}
function star(x: number, y: number, k: string, v: string) {
  b(x - 1, y, 3, 1, v);
  b(x, y - 2, 1, 5, v);
  p(x, y, k);
}

// ---------------------------------------------------------------- lettering
// Small words are set small, as a painter sets them: between rules, or beside the big word.
const STOP = new Set([
  'OF',
  'THE',
  'A',
  'AN',
  'AND',
  '&',
  'IN',
  'ON',
  'TO',
  'FOR',
  'VS',
  'VS.',
  'DE',
  'LA',
  'LE',
  'DU',
  'DER',
  'DIE',
  'DAS',
  'AT',
  'BY',
  'OR',
  'VOL.',
  'VOL',
  'PART',
  'EP.',
  'II',
  'III',
  'IV',
  'VI',
  'GT',
  'HD',
  'M.',
  'MR.',
  'DR.',
  'ST.',
  'JR.',
]);
const isSmall = (t: string) =>
  STOP.has(t) || /^\d{1,2}$/.test(t) || /^\d+D$/.test(t) || /^\d+\.\d+$/.test(t) || /^[A-Z]\.?$/.test(t);
interface Run {
  small: boolean;
  words: string[];
  end?: boolean;
}
/** Splits a title into runs of big and small words; a dash or colon ends a run. */
function runs(title: string): Run[] {
  const out: Run[] = [];
  for (const raw of title.split(' ')) {
    if (!raw) continue;
    let last = out.at(-1);
    if (raw === '-' || raw === ':') {
      if (last) last.end = true;
      continue;
    }
    const brk = /[:-]$/.test(raw) && raw.length > 1;
    const t = brk ? raw.slice(0, -1) : raw;
    const small = isSmall(t);
    if (last && last.small === small && !last.end) last.words.push(t);
    else out.push((last = { small, words: [t] }));
    if (brk) last.end = true;
  }
  if (out.every((r) => r.small)) return [{ small: false, words: out.flatMap((r) => r.words) }];
  return out;
}
interface Line {
  text: string;
  small: boolean;
  cut?: boolean;
}
interface Lines extends Array<Line> {
  /** Small words are set as big ones. */
  plain?: boolean;
}
/** Candidate settings: lines of { text, small }, the trailing small run beside or below. */
function settings(title: string): Lines[] {
  const rs = runs(title);
  const bigWords = rs.filter((r) => !r.small).flatMap((r) => r.words);
  const longest = Math.max(...bigWords.map((w) => w.length));
  const total = bigWords.join(' ').length;
  const out: Lines[] = [];
  // A single long word may be cut where a painter would cut it.
  const cut = (w: string): [string, string] => {
    let best = 0;
    let score = 1e9;
    for (let k = 3; k <= w.length - 3; k++) {
      const v = 'AEIOUY';
      const sc = abs(k - w.length / 2) + (v.includes(w.charAt(k)) ? 1.5 : 0) + (v.includes(w.charAt(k + 1)) ? 0 : 1);
      if (sc < score) {
        score = sc;
        best = k;
      }
    }
    return [w.slice(0, best), w.slice(best)];
  };
  const plain: Run[] = [{ small: false, words: title.split(' ').filter((t) => t && t !== '-') }];
  const ways: [Run[], number][] = [
    [rs, longest],
    [plain, 1],
  ];
  for (const [parts, lo] of ways)
    for (let limit = lo; limit <= total + 6; limit++) {
      const lines: Lines = [];
      for (const r of parts) {
        if (r.small) {
          lines.push({ text: r.words.join(' '), small: true });
          continue;
        }
        let line = '';
        for (const w of r.words) {
          if (line && line.length + 1 + w.length > limit) {
            lines.push({ text: line, small: false });
            line = w;
          } else line = line ? line + ' ' + w : w;
        }
        if (line) lines.push({ text: line, small: false });
      }
      // Setting small words as big is a last resort, for when the proper setting would be tiny.
      if (parts === plain && rs.some((r) => r.small)) lines.plain = true;
      if (!out.some((o) => JSON.stringify(o) === JSON.stringify(lines))) out.push(lines);
      if (lines.filter((line) => !line.small).length === 1) break;
    }
  const [only] = bigWords;
  if (only && bigWords.length === 1 && longest >= 8) {
    const lines: Line[] = [];
    for (const r of rs) {
      if (r.small) lines.push({ text: r.words.join(' '), small: true });
      else {
        const [x, y] = cut(only);
        lines.push({ text: x, small: false }, { text: y, small: false });
      }
    }
    out.push(lines.map((line) => ({ ...line, cut: true })));
  }
  return out;
}
interface Setting {
  score: number;
  face: Face;
  /** The scale of the big words, and of the small ones. */
  S: number;
  s: number;
  lines: Line[];
  /** The last line stands beside the one before it. */
  beside: boolean;
  width: number;
  height: number;
  gapBig: number;
  gapSmall: number;
}
/**
 * The largest whole-number setting of a title in a box, over the three faces. `like` is the face
 * this painter prefers. Answers lines with their positions, ready to paint.
 */
export function set(title: string, W: number, H: number, like: number): Setting | null {
  let best: Setting | null = null;
  for (const lines of settings(title))
    for (const [fi, face] of FACES.entries()) {
      const last = lines.at(-1);
      const prev = lines.at(-2);
      for (const beside of [false, true]) {
        if (beside && !(last?.small && prev && !prev.small && last.text.length <= 6)) continue;
        for (let S = floor(H / face.h); S >= 1; S--) {
          const s = max(1, round(S * 0.5));
          const gapBig = max(2, S * 2);
          const gapSmall = max(3, s * 3);
          const rows = beside ? lines.slice(0, -1) : lines;
          let height = 0;
          let width = 0;
          rows.forEach((line, i) => {
            const k = line.small ? s : S;
            height += face.h * k + (i ? (line.small || rows[i - 1]?.small ? gapSmall : gapBig) : 0);
            let lw = measure(face, line.text) * k;
            if (beside && last && i === rows.length - 1) lw += S * 2 + measure(face, last.text) * s;
            width = max(width, lw);
          });
          if (width > W || height > H) continue;
          const ink = rows.reduce(
            (a, line) => a + measure(face, line.text) * (line.small ? s : S) * face.h * (line.small ? s : S),
            0,
          );
          const score =
            (ink / (W * H)) *
            (fi === like ? 1.4 : 1) *
            (lines[0]?.cut ? 0.7 : 1) *
            (lines.plain ? 0.62 : 1) *
            (beside ? 1.06 : 1);
          if (!best || score > best.score) best = { score, face, S, s, lines, beside, width, height, gapBig, gapSmall };
          break;
        }
      }
    }
  return best;
}
interface Style {
  fill: string;
  shade: string;
  /** How many pixels the shade is deep. */
  depth: number;
  line?: string | null;
  lean?: boolean;
  /** The colour of the lower half, when it has one of its own. */
  split?: string | null;
}
/** Paints a line in a face at a whole-number scale. A lean shears pixel rows, never whole glyph rows. */
function letters(text: string, x: number, y: number, k: number, face: Face, style: Style) {
  const H0 = face.h * k;
  const slope = style.lean ? 0.25 : 0;
  const { split } = style;
  const ink = (dx: number, dy: number, color: string | ((yy: number) => string), grow: number) => {
    let at = x;
    for (const ch of text) {
      const rows = face.glyphs[ch] ?? face.glyphs[' '];
      rows.forEach((row, j) => {
        for (let r = 0; r < k; r++) {
          const yy = j * k + r;
          const shift = floor((H0 - 1 - yy) * slope);
          let run = -1;
          for (let i = 0; i <= row.length; i++) {
            const on = row[i] === '#';
            if (on && run < 0) run = i;
            if (!on && run >= 0) {
              const color2 = typeof color === 'function' ? color(yy) : color;
              b(
                at + run * k + dx + shift - grow,
                y + yy + dy - (r === 0 && grow ? grow : 0),
                (i - run) * k + 2 * grow,
                1 + (r === k - 1 && grow ? grow : 0) + (r === 0 && grow ? grow : 0),
                color2,
              );
              run = -1;
            }
          }
        }
      });
      at += rows[0].length * k + face.gap * k;
    }
  };
  if (style.line) ink(0, 0, style.line, 1);
  for (let d = style.depth; d > 0; d--) ink(d, d, style.shade, 0);
  ink(0, 0, split ? (yy) => (yy < H0 * 0.45 ? style.fill : split) : style.fill, 0);
}
interface Colors {
  small: string;
  rule: string;
  /** For every other line. */
  alt: string | null;
}
/** Paints a setting centred in a box; answers the top and bottom of what it painted. */
function paintSet(st: Setting, box: Box, style: Style, colors: Colors): Pair {
  const { face, S, s, lines, beside, height, gapBig, gapSmall } = st;
  const rows = beside ? lines.slice(0, -1) : lines;
  let y = round(box.y + (box.h - height) / 2);
  const top = y;
  rows.forEach((line, i) => {
    const k = line.small ? s : S;
    if (i) y += line.small || rows[i - 1]?.small ? gapSmall : gapBig;
    let lw = measure(face, line.text) * k;
    const tail = beside && i === rows.length - 1 ? lines.at(-1) : null;
    if (tail) lw += S * 2 + measure(face, tail.text) * s;
    const x = round(box.x + (box.w - lw) / 2);
    const fill = line.small ? colors.small : i % 2 && colors.alt ? colors.alt : style.fill;
    letters(line.text, x, y, k, face, {
      ...style,
      fill,
      depth: line.small ? min(1, style.depth) : style.depth,
      lean: line.small ? false : style.lean,
      split: line.small ? null : style.split,
    });
    if (line.small) {
      // Rules either side of a small line.
      const lx = x - 4;
      const rx = x + lw + 3;
      const mid = y + round((face.h * k) / 2);
      if (lx - box.x > 8) {
        b(box.x + 2, mid, lx - box.x - 2, 1, colors.rule);
        b(box.x + 2, mid + 2, lx - box.x - 6, 1, colors.rule);
      }
      if (box.x + box.w - rx > 8) {
        b(rx, mid, box.x + box.w - rx - 2, 1, colors.rule);
        b(rx + 4, mid + 2, box.x + box.w - rx - 6, 1, colors.rule);
      }
    }
    if (tail)
      letters(tail.text, x + measure(face, line.text) * k + S * 2, y, s, face, {
        ...style,
        fill: colors.small,
        depth: min(1, style.depth),
        lean: false,
        split: null,
      });
    y += face.h * k;
  });
  return [top, y];
}

// ---------------------------------------------------------------- sign faces
// Painted in the ramp's own greys, so the dots leave them whole: dark boards with light letters,
// two of middle grey, none so light that it outshines the game in focus, and red, the rare third ink, on two of ten.
type Enamel = [ground: string, light: string, trim: string, letter: string, shade: string];
const ENAMELS: [Enamel, ...Enamel[]] = [
  // ground, light, trim, letter, shade
  ['#2c2c2c', '#404040', '#b2b2b2', '#ececec', '#0c0c0c'],
  ['#585858', '#747474', '#b2b2b2', '#ececec', '#0c0c0c'],
  ['#2c2c2c', '#404040', '#be5c56', '#ececec', '#0c0c0c'],
  ['#404040', '#747474', '#d0d0d0', '#ececec', '#0c0c0c'],
  ['#0c0c0c', '#2c2c2c', '#747474', '#d0d0d0', '#0c0c0c'],
  ['#747474', '#929292', '#2c2c2c', '#0c0c0c', '#585858'],
  ['#404040', '#2c2c2c', '#d0d0d0', '#ececec', '#0c0c0c'],
  ['#2c2c2c', '#0c0c0c', '#be5c56', '#d0d0d0', '#0c0c0c'],
  ['#2c2c2c', '#0c0c0c', '#d0d0d0', '#ececec', '#0c0c0c'],
  ['#404040', '#2c2c2c', '#b2b2b2', '#ececec', '#0c0c0c'],
];
const pick = <T>(all: [T, ...T[]], n: number): T => all[n % all.length] ?? all[0];
function sun(cx: number, cy: number, r: number, k: string, ray: string, n = 14) {
  for (let i = 0; i < n; i++) {
    const a = (Math.PI * (i + 0.5)) / n;
    l(cx, cy, round(cx - Math.cos(a) * r * 1.9), round(cy - Math.sin(a) * r * 1.9), ray);
  }
  oval(cx, cy, r + 2, r + 2, ray);
  oval(cx, cy, r, r, k);
}
function starRow(cx: number, y: number, n: number, k: string, v: string) {
  for (let i = 0; i < n; i++) star(round(cx + (i - (n - 1) / 2) * 12), y, k, v);
}
function diamonds(x0: number, x1: number, y: number, k: string) {
  for (let x = x0; x <= x1 - 5; x += 8) {
    b(x + 2, y - 2, 1, 5, k);
    b(x + 1, y - 1, 3, 3, k);
    b(x, y, 5, 1, k);
  }
}
function chevrons(x0: number, x1: number, y: number, k: string) {
  for (let x = x0; x <= x1 - 6; x += 7)
    for (let i = 0; i < 4; i++) {
      p(x + i, y + i, k);
      p(x + 6 - i, y + i, k);
    }
}
/** A board painted from the facts: the title gives the lettering and its breaks. Answers which board it is. */
export function painted(g: Facts, canvas: HTMLCanvasElement, w: number, h: number): string {
  sheet(canvas, w, h);
  const name = g.title ?? '';
  const v = hash(name + '/' + (g.maker || ''));
  const [base, light, trim, face, shade] = pick(ENAMELS, v >>> 3);
  seed(v);
  // Of a name in other letters only a dash may be left, which is no word.
  const title = /[^-: ]/.test(clean(name)) ? clean(name) : 'GAME';
  const short =
    runs(title)
      .flatMap((r) => r.words)
      .join(' ').length <= 12;
  const comps: [string, ...string[]] = [
    'rays',
    short ? 'sunrise' : 'rays',
    'sash',
    short ? 'roundel' : 'moon',
    short ? 'ribbon' : 'bands',
    'bands',
    'chequer',
    'panel',
    'moon',
    short ? 'arrow' : 'panel',
    'waves',
    short ? 'sunrise' : 'chequer',
  ];
  const comp = pick(comps, v >>> 9);
  const cx = round(w / 2);
  const cy = round(h / 2);
  b(0, 0, w, h, base);
  let box: Box = { x: 9, y: 9, w: w - 18, h: h - 18 };
  let motif = true;
  if (comp === 'rays') {
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const n = Math.atan2(j - cy, i - cx) * 5.1;
        if (n - floor(n) < 0.45) p(i, j, light);
      }
    for (const z of [4]) {
      b(z, z + 4, 1, h - 2 * z - 8, trim);
      b(w - 1 - z, z + 4, 1, h - 2 * z - 8, trim);
      b(z + 4, z, w - 2 * z - 8, 1, trim);
      b(z + 4, h - 1 - z, w - 2 * z - 8, 1, trim);
    }
    box = { x: 12, y: 12, w: w - 24, h: h - 24 };
  } else if (comp === 'sunrise') {
    const hz = round(h * 0.6);
    for (let j = 0; j < hz; j++)
      for (let i = 0; i < w; i++) {
        const n = Math.atan2(hz - j, i - cx) * 7;
        if (n - floor(n) < 0.5) p(i, j, light);
      }
    sun(cx, hz, round(min(w, h) * 0.16), trim, light);
    b(0, hz, w, h - hz, shade);
    for (let j = hz + 4; j < h; j += 5) b(round((j - hz) * 0.8), j, w - round((j - hz) * 1.6), 1, base);
    b(0, hz, w, 2, trim);
    box = { x: 10, y: 8, w: w - 20, h: round(hz * 0.62) };
    motif = false;
    // The name sits in the sky or on the ground, whichever is larger for it.
    const ground = { x: 10, y: hz + 6, w: w - 20, h: h - hz - 12 };
    const a = set(title, box.w, box.h, (v >>> 19) % 3);
    const bb = set(title, ground.w, ground.h, (v >>> 19) % 3);
    if (bb && (!a || bb.score > a.score * 1.2)) box = ground;
  } else if (comp === 'sash') {
    const band = round(min(w, h) * 0.36);
    for (let j = 0; j < h; j++) {
      const s = round((((h - j) * w) / h) * 0.9 - band / 2 + w * 0.05);
      b(s, j, band, 1, light);
      b(s - 3, j, 2, 1, trim);
      b(s + band + 1, j, 2, 1, trim);
    }
    b(0, 0, w, 3, trim);
    b(0, h - 3, w, 3, trim);
  } else if (comp === 'roundel') {
    const ch = title.replace(/[^A-Z0-9]/g, '')[0] || 'A';
    const r = round(min(w * 0.3, h * 0.24));
    const oy = round(h * 0.07) + r;
    oval(cx, oy, r + 2, r + 2, trim);
    oval(cx, oy, r, r, light);
    oval(cx, oy, r - 4, r - 4, base);
    const fc = FACES[2];
    const k = max(1, floor((r * 1.15) / fc.h));
    const gw = measure(fc, ch) * k;
    letters(ch, round(cx - gw / 2), round(oy - (fc.h * k) / 2), k, fc, { fill: face, shade, depth: 1 });
    for (const sgn of [-1, 1]) {
      const x0 = sgn < 0 ? 6 : cx + r + 6;
      const len = round(w / 2 - r - 12);
      b(x0, oy, len, 1, trim);
      b(x0 + (sgn < 0 ? 3 : 0), oy + 3, len - 3, 1, trim);
    }
    box = { x: 10, y: oy + r + 8, w: w - 20, h: h - oy - r - 16 };
    motif = false;
  } else if (comp === 'ribbon') {
    const r = round(min(w, h) * 0.43);
    oval(cx, cy, r + 3, r + 3, trim);
    oval(cx, cy, r, r, light);
    for (let i = 0; i < 28; i++) {
      const a = (i * Math.PI) / 14;
      p(round(cx + Math.cos(a) * (r + 6)), round(cy + Math.sin(a) * (r + 6)), trim);
    }
    const bh = round(h * 0.34);
    const by = round(cy - bh / 2);
    b(2, by + 5, 8, bh, shade);
    b(w - 10, by + 5, 8, bh, shade);
    b(6, by, w - 12, bh, trim);
    b(8, by + 1, w - 16, 1, face);
    box = { x: 12, y: by + 4, w: w - 24, h: bh - 8 };
    motif = false;
  } else if (comp === 'bands') {
    const n = max(3, min(6, round(h / 30)));
    for (let i = 0; i < n; i++) if (i % 2) b(0, round((i * h) / n), w, round(h / n), light);
    for (let i = 1; i < n; i++) b(0, round((i * h) / n), w, 1, trim);
  } else if (comp === 'chequer') {
    for (let j = 0; j < 8; j++)
      for (let i = 0; i < w; i += 8) {
        b(i + (j < 4 ? 0 : 4), j, 4, 4, trim);
        b(i + (j < 4 ? 0 : 4), h - 8 + j, 4, 4, trim);
      }
    b(0, 8, w, 1, shade);
    b(0, h - 9, w, 1, shade);
    notched(6, 14, w - 12, h - 28, trim);
    box = { x: 13, y: 20, w: w - 26, h: h - 40 };
  } else if (comp === 'panel') {
    for (let j = 4; j < h; j += 6) for (let i = j % 12 ? 4 : 1; i < w; i += 6) b(i, j, 2, 2, light);
    const ph = round(h * 0.7);
    const py = round((h - ph) / 2);
    b(8, py, w - 16, ph, base);
    b(8, py, w - 16, 1, trim);
    b(8, py + ph - 1, w - 16, 1, trim);
    b(10, py + 3, w - 20, 1, trim);
    b(10, py + ph - 4, w - 20, 1, trim);
    box = { x: 13, y: py + 7, w: w - 26, h: ph - 14 };
  } else if (comp === 'moon') {
    const r = round(min(w, h) * 0.13);
    const mx = w - r - 12;
    const my = r + 12;
    for (let u = -r; u <= r; u++)
      for (let q = -r; q <= r; q++)
        if (u * u + q * q <= r * r && (u - r * 0.5) ** 2 + (q + r * 0.3) ** 2 > (r * 0.9) ** 2) p(mx + u, my + q, trim);
    for (let i = 0; i < 9; i++) star(rand(8, w - 8), rand(6, round(h * 0.3)), face, light);
    b(6, h - 7, w - 12, 1, trim);
    b(6, h - 5, w - 12, 1, trim);
    box = { x: 10, y: round(h * 0.3), w: w - 20, h: round(h * 0.62) };
    motif = false;
  } else if (comp === 'arrow') {
    // An old shop arrow: the name on a pointed board.
    const ah = round(h * 0.44);
    const ay = round((h - ah) / 2);
    const tip = round(ah * 0.45);
    for (let j = 0; j < ah; j++) {
      const d = abs(j - ah / 2);
      const cutx = round((tip * d) / (ah / 2));
      b(6, ay + j, w - 12 - tip + cutx, 1, trim);
    }
    for (let j = 2; j < ah - 2; j++) {
      const d = abs(j - ah / 2);
      const cutx = round((tip * d) / (ah / 2));
      b(8, ay + j, w - 18 - tip + cutx, 1, shade);
    }
    for (let i = 10; i < w - 10; i += 9) {
      p(i, ay - 6, trim);
      p(i, ay + ah + 5, trim);
    }
    box = { x: 12, y: ay + 4, w: w - 26 - tip, h: ah - 8 };
  } else {
    // Waves along the foot of the board.
    for (let k = 0; k < 4; k++) {
      const y0 = h - 10 - k * 7;
      for (let i = 0; i < w; i++) {
        const yy = y0 + round(Math.sin((i + k * 5) / 5) * 2);
        b(i, yy, 1, h - yy, k % 2 ? light : trim);
      }
    }
    box = { x: 10, y: 10, w: w - 20, h: h - 46 };
  }
  const like = (v >>> 19) % 3;
  const style: Style = {
    fill: face,
    shade,
    line: (v >>> 13) % 3 === 0 ? shade : null,
    depth: (v >>> 15) % 3,
    lean: (v >>> 17) % 6 === 0,
    split: (v >>> 21) % 4 === 0 ? trim : null,
  };
  const textBox =
    comp === 'sunrise' || comp === 'ribbon' || comp === 'arrow' ? box : { x: box.x, y: box.y, w: box.w, h: box.h };
  const st = set(title, textBox.w - 2 - style.depth, textBox.h - 2 - style.depth, like);
  if (!st) {
    // Too small a board for the name: one or two large initials, never a pattern without words.
    const ws = title.split(/[^A-Z0-9]+/).filter((x) => x && !['THE', 'OF', 'A', 'AN', 'AND', 'IN', 'ON'].includes(x));
    // Across the whole board, over its pattern; two letters if they come out large, else one.
    const fc = FACES[2];
    const room = { x: 5, y: 5, w: w - 10, h: h - 10 };
    const fit = (t: string) => floor(min((room.w - 1) / measure(fc, t), (room.h - 1) / fc.h));
    let ini = (ws[0] ?? 'G').charAt(0) + (ws[1]?.charAt(0) ?? '');
    if (ini.length > 1 && fit(ini) < 2) ini = ini.charAt(0);
    const k = max(1, fit(ini));
    const gw = measure(fc, ini) * k;
    const gh = fc.h * k;
    b(round(room.x + (room.w - gw) / 2) - 2, round(room.y + (room.h - gh) / 2) - 2, gw + 4, gh + 4, base);
    letters(ini, round(room.x + (room.w - gw) / 2), round(room.y + (room.h - gh) / 2), k, fc, {
      fill: face,
      shade,
      depth: k > 1 ? 1 : 0,
    });
    return comp;
  }
  const colors = {
    small: comp === 'ribbon' || comp === 'arrow' ? face : trim,
    rule: trim,
    alt: (v >>> 23) % 3 === 0 ? trim : null,
  };
  if (comp === 'ribbon' || comp === 'arrow') style.fill = comp === 'ribbon' ? shade : face;
  const [top, bottom] = paintSet(st, textBox, style, colors);
  // What the lettering leaves empty gets a painter's flourish.
  if (motif) {
    const up = top - textBox.y;
    const down = textBox.y + textBox.h - bottom;
    const kind = (v >>> 25) % 3;
    for (const [room, y] of [
      [up, round(textBox.y + up / 2)],
      [down, round(bottom + down / 2)],
    ] as const) {
      if (room < 12) continue;
      if (kind === 0) {
        starRow(cx, y, room > 30 ? 3 : 1, face, trim);
        b(textBox.x + 4, y, round(textBox.w / 2) - 26, 1, trim);
        b(cx + 22, y, round(textBox.w / 2) - 26, 1, trim);
      }
      if (kind === 1) diamonds(textBox.x + 4, textBox.x + textBox.w - 4, y, trim);
      if (kind === 2) chevrons(textBox.x + 4, textBox.x + textBox.w - 4, y - 2, trim);
    }
  }
  return comp;
}
function notched(x: number, y: number, w: number, h: number, k: string) {
  b(x + 4, y, w - 8, 1, k);
  b(x + 4, y + h - 1, w - 8, 1, k);
  b(x, y + 4, 1, h - 8, k);
  b(x + w - 1, y + 4, 1, h - 8, k);
  for (const [u, v, du, dv] of [
    [x, y, 1, 1],
    [x + w - 1, y, -1, 1],
    [x, y + h - 1, 1, -1],
    [x + w - 1, y + h - 1, -1, -1],
  ] as const) {
    p(u + du * 4, v + dv, k);
    p(u + du * 3, v + dv * 2, k);
    p(u + du * 2, v + dv * 3, k);
    p(u + du, v + dv * 4, k);
  }
}
export const clean = (t: string): string =>
  t
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[’`]/g, "'")
    .replace(/[^A-Z0-9 .\-&':!?,()+]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** The size of a game's cover in art pixels: about the same area for any screen shape. */
export function signSize(g: Facts): Pair {
  const [sw = 240, sh = 320] = (g.screen || '240x320').split('x').map(Number);
  const [a, d] = turnedSize(g.turn ?? '', sw, sh);
  const r = a / d;
  const w = Math.sqrt(32400 * r);
  const h = Math.sqrt(32400 / r);
  const k = min(1, 200 / h, 224 / w);
  return [round(w * k), round(h * k)];
}
