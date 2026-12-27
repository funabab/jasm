// The last picture: inside the night bus, beside the person from the bus stop. The coast goes by
// outside the windows, near things fast and far things slowly; every street lamp sends its light
// through the bus; the billboards along the road show games, and the one in the middle of the
// view comes into colour. Pointing at a billboard slows the bus down, a press opens its game.
// Everything is laid together in tones of grey, one byte a dot, and then turned into dots on one fixed grid.
import { getContext2d } from '../shared/canvas.ts';
import { reducedMotion } from '../shared/media-queries.ts';
import { $, getElementOf } from '../shared/dom.ts';
import { TABLE } from './art/ride-layout.ts';
import { GAMES } from './billboard-games.ts';
import pieces from './art/ride.webp?url';
import boardsAt from './art/boards.webp?url';
const TICK = 42;
const SPEED = 62;
const ROOM = 250; // dots a second; from one billboard to the next
const RAMP = [18, 38, 58, 82, 110, 140, 172, 204, 236];
const DEEP = [9, 18, 32, 50, 74, 106, 146, 192, 236];
const REDS = [18, 74, 140, 190];
const REDG = [18, 37, 68, 92];
const REDB = [18, 35, 64, 86];
const pack = (r: number, g: number, b: number) => ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
const B4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const BAYER = new Uint8Array(64);
for (let y = 0; y < 8; y++)
  for (let x = 0; x < 8; x++)
    BAYER[y * 8 + x] = Math.round(
      ((B4[(y % 4) * 4 + (x % 4)]! * 4 + [0, 2, 3, 1][(y >> 2) * 2 + (x >> 2)]! + 0.5) / 64) * 31,
    );
const mod = (a: number, m: number) => ((a % m) + m) % m;
const noise = (n: number) => {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
};
const CHANCE = Float32Array.from({ length: 4096 }, (_, n) => noise(n + 1)); // looked up, for what is asked at every dot

interface Piece {
  w: number;
  h: number;
  tone: Uint8Array;
  mask: Uint8Array;
}
/** A billboard on the road: its number, where its panel is, and the game on it. */
interface Board {
  i: number;
  x: number;
  y: number;
  game: number;
}

const pixels = async (src: string): Promise<ImageData> => {
  const i = new Image();
  i.src = src;
  await i.decode();
  const c = document.createElement('canvas');
  c.width = i.width;
  c.height = i.height;
  const g = getContext2d(c, { willReadFrequently: true });
  g.drawImage(i, 0, 0);
  return g.getImageData(0, 0, i.width, i.height);
};

export async function start(el: HTMLElement): Promise<void> {
  if (!el.parentElement) throw new Error('the ride stands nowhere');
  const host: HTMLElement = el.parentElement;
  const link = getElementOf(HTMLAnchorElement, '.passing', host);
  const canvas = document.createElement('canvas');
  const g = getContext2d(canvas, { alpha: false });
  let atlas: ImageData;
  let shots: ImageData;
  try {
    [atlas, shots] = await Promise.all([pixels(pieces), pixels(boardsAt)]);
  } catch {
    host.classList.add('bare');
    return;
  } // the words stand by themselves
  const cut = ([x0, y0, w, h]: readonly [number, number, number, number]): Piece => {
    const tone = new Uint8Array(w * h);
    const mask = new Uint8Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = ((y0 + y) * atlas.width + x0 + x) * 4;
        tone[y * w + x] = atlas.data[i]!;
        mask[y * w + x] = atlas.data[i + 1]! > 127 ? 1 : 0;
      }
    return { w, h, tone, mask };
  };
  const { pieces: all } = TABLE;
  const P = {
    wall: cut(all.wall),
    rider: cut(all.rider),
    board: cut(all.board),
    palm: cut(all.palm),
    palm2: cut(all.palm2),
    lamp: cut(all.lamp),
    town: cut(all.town),
    verge: cut(all.verge),
  };
  const [PW, PH] = TABLE.panel;
  const colours = GAMES.map((_, n) => {
    const c = new Uint32Array(PW * PH);
    const t = new Uint8Array(PW * PH);
    for (let i = 0; i < PW * PH; i++) {
      const k = (Math.floor(i / PW) * shots.width + n * PW + (i % PW)) * 4;
      const r = shots.data[k]!;
      const gr = shots.data[k + 1]!;
      const b = shots.data[k + 2]!;
      c[i] = pack(r, gr, b);
      t[i] = Math.min(255, 26 + (0.3 * r + 0.59 * gr + 0.11 * b) * 0.86);
    }
    return { c, t };
  });
  el.append(canvas);

  let k = 1;
  let cols = 0;
  let rows = 0;
  let top = 0;
  let seat = 0;
  let tone: Uint8Array;
  let kind: Uint8Array;
  let tint: Uint32Array;
  let image: ImageData;
  let out: Uint32Array;
  let light: Float32Array;
  let way = 120;
  let pace = 1;
  let seen = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last = 0;
  let t = 0;
  let over: Board | null = null;
  let pointer: [x: number, y: number] | null = null;
  let boards: Board[] = [];
  let now = -1;
  const colour = new Map<number, number>(); // billboard number -> how far it is in colour, 0..16
  function fit() {
    const dpr = devicePixelRatio || 1;
    const vw = host.clientWidth;
    const vh = host.clientHeight;
    const narrow = vw < 700;
    k = Math.max(1, Math.round((narrow ? vw / 215 : Math.max(1.9, vh / 440)) * dpr)) / dpr;
    cols = Math.ceil(vw / k);
    rows = Math.ceil(vh / k);
    canvas.width = cols;
    canvas.height = rows;
    Object.assign(canvas.style, { width: `${cols * k}px`, height: `${rows * k}px` });
    top = Math.max(
      rows - TABLE.high,
      Math.ceil(($('.actions', host).getBoundingClientRect().bottom - host.getBoundingClientRect().top) / k) + 14,
    ); // never behind the words
    seat = Math.round(cols * (narrow ? 0.76 : 0.7));
    tone = new Uint8Array(cols * rows);
    kind = new Uint8Array(cols * rows);
    tint = new Uint32Array(cols * rows);
    image = g.createImageData(cols, rows);
    out = new Uint32Array(image.data.buffer);
    light = new Float32Array(cols);
    last = 0;
    draw();
    wake();
  }
  /** Lays a piece with its top left at x, y (y from the scene's own top); `tile`: over and over, across. */
  function lay(
    p: Piece,
    x: number,
    y: number,
    what: number,
    { tile = false, gain = 1, lit = null }: { tile?: boolean; gain?: number; lit?: Float32Array | null } = {},
  ) {
    x = Math.round(x);
    y = Math.round(y) + top;
    const from = tile ? 0 : Math.max(0, x);
    const to = tile ? cols : Math.min(cols, x + p.w);
    for (let j = Math.max(0, -y); j < p.h && y + j < rows; j++)
      for (let i = from, o = (y + j) * cols; i < to; i++) {
        const s = j * p.w + (tile ? mod(i - x, p.w) : i - x);
        if (p.mask[s]) {
          const v = p.tone[s]! * (lit ? gain + lit[i]! : gain);
          tone[o + i] = v > 255 ? 255 : v;
          kind[o + i] = what;
          tint[o + i] = 0;
        }
      }
  }
  function draw() {
    const { sea, foot } = TABLE;
    const moon = TABLE.moon;
    const mx = Math.round(seat - (cols < 300 ? 110 : 150));
    const my = moon[0];
    const mr = moon[1];
    const drift = Math.floor(t * 9);
    const flick = Math.floor(t * 2.4) * 117;
    tone.fill(0);
    kind.fill(0);
    tint.fill(0);
    // ---- the sky, the red moon, the sea with its light on it
    for (let y = 0; y < foot; y++) {
      const o = (y + top) * cols;
      const wet = y >= sea;
      const base = wet ? 26 + (y - sea) * 0.5 : Math.max(0, (y / sea) ** 2.2 * 92);
      const dy = y - my;
      if (y + top < 0) continue;
      for (let x = 0; x < cols; x++) {
        const dx = x - mx;
        let v = base;
        if (!wet) {
          const d = dx * dx + dy * dy;
          if (d < mr * mr) {
            kind[o + x] = 3;
            v = 235 - Math.max(0, dy) * 1.2;
          } else v += 5200 / (d ** 0.5 + 40) - 24;
          if (v < 12 && y > 12 && CHANCE[(x * 73 + y * 1319) & 4095]! > 0.9975) v = 190;
        } else {
          const r = Math.abs(dx) / (18 + (y - sea) * 1.5);
          const s = CHANCE[(((x + drift) >> 2) * 31 + y * 1573 + flick) & 4095]!;
          v += s > 0.62 ? 46 * Math.max(0, 1 - Math.abs(dx) / 260) + 14 : 0;
          if (r < 1 && s > 0.35 + r * 0.5) {
            kind[o + x] = 3;
            v = 210 * (1 - r * 0.5);
          }
        }
        tone[o + x] = v < 0 ? 0 : v > 255 ? 255 : v;
      }
    }
    // ---- what goes by, from far to near
    lay(P.town, way * 0.1, sea - P.town.h + 3, 1, { tile: true, gain: 0.8 });
    for (let i = Math.floor((-way * 0.55) / 170) - 1; i * 170 + way * 0.55 < cols + 60; i++) {
      const p = P[noise(i * 3.7) > 0.45 ? 'palm' : 'palm2'];
      lay(p, i * 170 + noise(i) * 80 + way * 0.55, foot - p.h + 4, 2);
    }
    lay(P.verge, way * 0.8, foot - P.verge.h, 2, { tile: true });
    boards = [];
    for (let i = Math.floor((-way - 200) / ROOM); i * ROOM + way < cols + 20; i++) {
      const x = Math.round(i * ROOM + way);
      const y = foot - P.board.h + TABLE.sink;
      const game = mod(-i, GAMES.length);
      const shown = colours[game];
      if (!shown) continue;
      const px = x + TABLE.at[0];
      const py = y + TABLE.at[1];
      lay(P.board, x, y, 2);
      boards.push({ i, x: px, y: py, game });
      const on = colour.get(i) ?? 0;
      const { c, t: grey } = shown;
      for (let j = 0; j < PH; j++) {
        const o = (py + j + top) * cols;
        if (py + j + top < 0) continue;
        for (let u = Math.max(0, -px); u < PW && px + u < cols; u++) {
          const s = j * PW + u;
          const q = o + px + u;
          kind[q] = 1;
          tone[q] = grey[s]!;
          tint[q] = on && B4[(j & 3) * 4 + (u & 3)]! < on ? c[s]! : 0;
        }
      }
    }
    // ---- lamps close by: they pass fast, and light up the bus
    light.fill(0);
    const near = 470;
    const quick = way * 1.9;
    for (let i = Math.floor((-quick - 60) / near); i * near + quick < cols + 260; i++) {
      const x = i * near + quick;
      lay(P.lamp, x, TABLE.lamp, 2);
      for (let u = Math.max(0, Math.floor(x - 170)); u < Math.min(cols, x + 230); u++)
        light[u]! += 1.5 * Math.exp(-(((u - x - 58) / 62) ** 2));
    }
    // ---- the bus: it rocks by a dot now and then
    const rock = reducedMotion.matches ? 0 : noise(Math.floor(t * 5)) > 0.86 ? 1 : 0;
    const shine = 0.9 + 0.1 * noise(Math.floor(t * 9));
    lay(P.wall, seat + TABLE.wall[0], TABLE.wall[1] + rock, 2, { tile: true, gain: 0.72, lit: light });
    lay(P.rider, seat + TABLE.rider[0], TABLE.rider[1] + rock, 2, { gain: shine, lit: light.map((v) => v * 0.35) });
    // ---- into dots
    for (let y = 0; y < rows; y++)
      for (let x = 0, o = y * cols; x < cols; x++, o++) {
        if (tint[o]) {
          out[o] = tint[o]!;
          continue;
        }
        const b = BAYER[(y & 7) * 8 + (x & 7)]!;
        const K = kind[o];
        if (K === 3) {
          const q = Math.min(3, ((tone[o]! * 3.4) / 32 + b / 4) >> 3);
          out[o] = pack(REDS[q]!, REDG[q]!, REDB[q]!);
        } else {
          const q = Math.min(8, (tone[o]! + b) >> 5);
          const v = K === 2 ? DEEP[q]! : RAMP[q]!;
          out[o] = 0xff000000 | (v << 16) | (v << 8) | v;
        }
      }
    g.putImageData(image, 0, 0);
  }
  const inBoard = (b: Board, x: number, y: number) =>
    x >= b.x - 4 && x < b.x + PW + 4 && y >= b.y - 4 && y < b.y + PH + 4;
  function choose() {
    // The one pointed at, otherwise the one nearest to the middle of the free windows.
    const to = pointer;
    over = to ? (boards.find((b) => inBoard(b, to[0], to[1] - top)) ?? null) : null;
    const eye = cols < 300 ? cols * 0.26 : seat * 0.55;
    const pick =
      over ??
      boards
        .filter((b) => b.x > -PW * 0.3 && b.x < cols - PW * 0.7)
        .sort((a, b) => Math.abs(a.x + PW / 2 - eye) - Math.abs(b.x + PW / 2 - eye))[0];
    for (const b of boards) {
      const v = colour.get(b.i) ?? 0;
      colour.set(b.i, Math.max(0, Math.min(16, v + (b === pick ? 2 : -1))));
    }
    for (const i of colour.keys()) if (!boards.some((b) => b.i === i)) colour.delete(i);
    if (pick && pick.game !== now) {
      now = pick.game;
      const game = GAMES[now];
      if (game) {
        link.href = game.href;
        link.textContent = `Play ${game.title}`;
        link.hidden = false;
      }
    }
    host.style.cursor = over ? 'pointer' : '';
  }
  function step() {
    timer = undefined;
    if (!seen || document.hidden || !cols) return;
    const at = performance.now();
    const dt = Math.min(0.12, (at - (last || at)) / 1000);
    last = at;
    t += dt;
    pace += ((over || link.matches(':hover, :focus-visible') ? 0 : 1) - pace) * 0.12;
    if (pace < 0.02) pace = 0;
    way += dt * SPEED * pace;
    draw();
    choose();
    timer = setTimeout(step, Math.max(8, TICK - (performance.now() - at)));
  }
  function wake() {
    if (timer || !seen || !cols) return;
    last = 0;
    if (reducedMotion.matches) {
      for (let i = 0; i < 9; i++) {
        draw();
        choose();
      }
      draw();
      return;
    }
    step();
  }
  host.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || (e.target instanceof Element && e.target.closest('a'))) {
      pointer = null;
      return;
    }
    const r = canvas.getBoundingClientRect();
    pointer = [(e.clientX - r.left) / k, (e.clientY - r.top) / k];
    if (reducedMotion.matches) {
      choose();
      draw();
    }
  });
  host.addEventListener('pointerleave', () => {
    pointer = null;
  });
  host.addEventListener('click', (e) => {
    if (e.target instanceof Element && e.target.closest('a')) return;
    const r = canvas.getBoundingClientRect();
    const x = (e.clientX - r.left) / k;
    const y = (e.clientY - r.top) / k - top;
    const b = boards.find((q) => inBoard(q, x, y));
    const game = b && GAMES[b.game];
    if (game) location.href = game.href;
  });
  new IntersectionObserver(
    ([e]) => {
      seen = e?.isIntersecting ?? false;
      wake();
    },
    { rootMargin: '80px 0px' },
  ).observe(host);
  document.addEventListener('visibilitychange', wake);
  reducedMotion.addEventListener('change', wake);
  let width = 0;
  const coarse = matchMedia('(pointer: coarse)').matches;
  new ResizeObserver(() => {
    if (!coarse || innerWidth !== width) {
      width = innerWidth;
      fit();
    }
  }).observe(host);
}
