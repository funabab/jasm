// "Take it": while the game plays by itself, a large Play key lies over it and a hand of dots taps
// it, so that nobody has to read anything. Both stay in the middle; a click anywhere on the game
// takes it. Then a ring of dots runs over the whole picture and key and hand are gone.
import { dissolve } from '../shared/dither.ts';
import { reducedMotion } from '../shared/media-queries.ts';
import { getContext2d } from '../shared/canvas.ts';
import type { Pair } from '../emulator/player/rotation.ts';
import { $, getElementOf } from '../shared/dom.ts';
const HAND = [
  '    oo        ',
  '   o##o       ',
  '   o##o       ',
  '   o##o       ',
  '   o##ooo     ',
  '   o##o##ooo  ',
  ' oo o##o##o##o',
  'o##oo##o##o##o',
  'o###o########o',
  ' o##o########o',
  '  o##########o',
  '  o#########:o',
  '   o########:o',
  '   o#######:o ',
  '    o#####::o ',
  '    o::::::o  ',
  '    oooooooo  ',
];
const TIP: Pair = [4.5, 1];
const DOT = 3;
const CELL = 6;
const TICK = 50;
const ROUND = 30;
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
/** `over` covers the game; `take` is called when the visitor wants it. Answers show(on). */
export function hand(over: HTMLElement, take: () => void): (on: boolean) => void {
  const key = $('.take', over);
  const rings = getElementOf(HTMLCanvasElement, '.rings', over);
  const pic = getElementOf(HTMLCanvasElement, '.hand', over);
  const shade = $('.shade', over);
  const g = getContext2d(rings);
  const h = getContext2d(pic);
  pic.width = 14;
  pic.height = HAND.length;
  HAND.forEach((r, y) =>
    [...r].forEach((c, x) => {
      if (c !== ' ') {
        h.fillStyle = c === 'o' ? '#101010' : c === ':' ? '#a8a8a8' : '#f2f2f2';
        h.fillRect(x, y, 1, 1);
      }
    }),
  );
  let on = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let n = 0;
  let seen = false;
  /** The middle, once the size is known. */
  let at: Pair | null = null;
  let ring = -1;
  let burst = -1;
  let W = 0;
  let H = 0;
  let down = false;
  const snap = (v: number) => Math.round(v / DOT) * DOT;
  function size() {
    W = over.clientWidth;
    H = over.clientHeight;
    rings.width = Math.ceil(W / CELL);
    rings.height = Math.ceil(H / CELL);
    at = [W / 2, H / 2];
    draw();
  }
  /** A ring of dots, `r` px outside the key, looser the further it is. */
  function circle([mx, my]: Pair, r: number, wide: number, gone: number) {
    const kw = key.offsetWidth / 2;
    const kh = key.offsetHeight / 2;
    for (let y = 0; y < rings.height; y++)
      for (let x = 0; x < rings.width; x++) {
        const d = Math.hypot(
          Math.max(0, Math.abs((x + 0.5) * CELL - mx) - kw),
          Math.max(0, Math.abs((y + 0.5) * CELL - my) - kh),
        );
        const v = 1 - Math.abs(d - r) / wide;
        if (d > 0 && v * (1 - gone) > (BAYER[(y & 3) * 4 + (x & 3)]! + 0.5) / 16) g.fillRect(x, y, 1, 1);
      }
  }
  function draw() {
    if (!W || !at || (!on && burst < 0)) return;
    const kw = key.offsetWidth / 2;
    const kh = key.offsetHeight / 2;
    // By itself the hand comes, taps twice and draws back.
    const c = n % ROUND;
    const tap = !reducedMotion.matches && ((c >= 12 && c < 15) || (c >= 18 && c < 21));
    const away = reducedMotion.matches || tap ? 0 : c > 9 && c < 23 ? 9 : 18;
    if (tap && (c === 12 || c === 18)) ring = 0;
    else if (ring >= 0 && ++ring > 9) ring = -1;
    key.classList.toggle('down', tap || down);
    key.style.transform = `translate(${snap(at[0] - kw)}px, ${snap(at[1] - kh)}px)`;
    place(at[0] + kw * 0.66 + away, at[1] + kh * 0.5 + away);
    g.clearRect(0, 0, rings.width, rings.height);
    g.fillStyle = '#f2f2f2';
    if (ring >= 0) circle(at, 10 + ring * 9, 13, ring / 11);
    if (burst >= 0) circle(at, burst * (Math.max(W, H) / 7), 70, burst / 10);
  }
  const place = (x: number, y: number) => {
    pic.style.transform = `translate(${snap(x) - TIP[0] * DOT}px, ${snap(y) - TIP[1] * DOT}px)`;
  };
  function step() {
    timer = undefined;
    n++;
    if (burst >= 0 && ++burst > 8) {
      burst = -1;
      g.clearRect(0, 0, rings.width, rings.height);
    }
    draw();
    if ((on || burst >= 0) && seen && !document.hidden) timer = setTimeout(step, TICK);
  }
  const wake = () => {
    if (!timer && (on || burst >= 0)) step();
  };
  over.addEventListener('pointerdown', () => {
    down = true;
    draw();
  });
  addEventListener('pointerup', () => {
    down = false;
  });
  over.addEventListener('click', () => {
    if (on) take();
  });
  new IntersectionObserver(([e]) => {
    seen = !!e?.isIntersecting;
    if (seen) wake();
  }).observe(over);
  new ResizeObserver(size).observe(over);
  document.addEventListener('visibilitychange', wake);
  reducedMotion.addEventListener('change', wake);
  return (next) => {
    if (next === on) return;
    on = next;
    n = 4;
    ring = -1;
    over.classList.toggle('on', on);
    if (on) {
      over.hidden = false;
      size();
      dissolve(shade, true, 420);
      dissolve(key, true, 300);
      dissolve(pic, true, 300);
    } else {
      if (!reducedMotion.matches && at) burst = 0;
      dissolve(shade, false, 420);
      dissolve(key, false, 200);
      dissolve(pic, false, 0);
    }
    wake();
  };
}
