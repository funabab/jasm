// The small tag over the headline, "Bloody fast", goes fast. Its words are ordinary text, slanted
// and whole; behind the first letter the air is torn into streaks of dots that run back to the
// window's edge and fly in steps, twelve to the second. They are long when the page opens, while
// it is scrolled and under the pointer, and calm down again.
import { getContext2d } from '../shared/canvas.ts';
import { reducedMotion } from '../shared/media-queries.ts';
import { $ } from '../shared/dom.ts';
const BAYER = [
  0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54,
  22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29,
  53, 21,
];
type Rgb = readonly [r: number, g: number, b: number];
// From 1 on; 0 is not drawn.
const GREY: readonly Rgb[] = [
  [0, 0, 0],
  [48, 48, 48],
  [74, 74, 74],
  [108, 108, 108],
  [150, 150, 150],
  [196, 196, 196],
];
const RED: readonly Rgb[] = [
  [0, 0, 0],
  [58, 34, 33],
  [92, 50, 47],
  [130, 66, 62],
  [164, 80, 75],
  [190, 92, 86],
];
const SLANT = Math.tan((11 * Math.PI) / 180);
const TICK = 83;
const hash = (a: number, b: number) => {
  const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

export function start(el: HTMLElement): void {
  const c = document.createElement('canvas');
  const g = c.getContext('2d');
  const hero = el.closest<HTMLElement>('.hero');
  const wrap = el.closest('.wrap');
  if (!hero || !wrap) throw new Error('the tag stands nowhere');
  c.className = 'streaks';
  c.setAttribute('aria-hidden', 'true');
  $('.wrap', hero).before(c);
  let k = 4;
  let cols = 0;
  let rows = 0;
  let backs: number[] = [];
  let lanes: number[] = [];
  let picture: ImageData | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let seen = true;
  let step = 0;
  let push = 1;
  let over = false;
  let last = scrollY;

  /** Where the letters are, on the grid of dots: for every row, where the first one begins. */
  const fit = () => {
    const text = el.firstChild;
    const box = el.getBoundingClientRect();
    const home = hero.getBoundingClientRect();
    const css = getComputedStyle(el);
    const size = parseFloat(css.fontSize);
    if (!box.width || !g || !(text instanceof Text)) return;
    k = Math.max(2, Math.round((size / 40) * devicePixelRatio) / devicePixelRatio);
    const top = Math.floor((box.top - home.top) / k) * k;
    cols = Math.ceil((box.right - home.left) / k) + 2;
    rows = Math.ceil(box.height / k) + 2;
    c.width = cols;
    c.height = rows;
    Object.assign(c.style, { top: `${top}px`, width: `${cols * k}px`, height: `${rows * k}px` });
    const m = document.createElement('canvas');
    const q = getContext2d(m, { willReadFrequently: true });
    m.width = cols;
    m.height = rows;
    q.font = `${css.fontWeight} ${size}px ${css.fontFamily}`;
    const range = document.createRange();
    const up = q.measureText('B').fontBoundingBoxAscent;
    for (let i = 0; i < text.length; i++) {
      range.setStart(text, i);
      range.setEnd(text, i + 1);
      const r = range.getBoundingClientRect();
      const lean = r.height * SLANT;
      const x = r.left - home.left + lean / 2;
      const y = r.top - home.top - top + up;
      const mid = r.top - home.top - top + r.height / 2;
      q.setTransform(1 / k, 0, -SLANT / k, 1 / k, (mid * SLANT) / k, 0);
      q.fillText(text.data.charAt(i), x, y);
    }
    const a = q.getImageData(0, 0, cols, rows).data;
    let lane = 0;
    backs = [];
    lanes = [];
    for (let y = 0; y < rows; y++) {
      let x = 0;
      while (x < cols && a[(y * cols + x) * 4 + 3]! < 90) x++;
      backs.push(x);
      lanes.push(y % 5 === 4 || y % 5 === 1 ? 0 : y % 5 === 0 ? ++lane : y % 5 === 2 ? ++lane : lane); // lines one and two dots high, with air between
    }
    const left = Math.min(...backs);
    backs = backs.map((x) => (x - left < rows * 0.45 ? x : 0)); // nothing behind a tail or a tall second letter
    picture = g.createImageData(cols, rows);
    draw();
    wake();
  };

  function draw() {
    if (!g || !picture) return;
    const d = picture.data;
    d.fill(0);
    const put = (x: number, y: number, rgb: Rgb) => {
      const i = (y * cols + x) * 4;
      d[i] = rgb[0];
      d[i + 1] = rgb[1];
      d[i + 2] = rgb[2];
      d[i + 3] = 255;
    };
    for (let y = 0; y < rows; y++) {
      const lane = lanes[y]!;
      const back = backs[y]!;
      const own = hash(lane, 1);
      const tone = lane % 4 === 2 ? RED : GREY;
      const fly = step * (2 + Math.floor(own * 3));
      const long = (0.45 + own * 0.8) * (30 + push * 60);
      if (!lane) continue;
      for (let x = back - 2; x >= 0; x--) {
        const far = (back - x) / long;
        if (far >= 1) break;
        const gust = hash(Math.floor((x + fly) / (5 + Math.floor(own * 9))), lane + 11);
        const v = (1 - far) * (0.35 + 0.95 * gust);
        const i = Math.min(5, Math.floor(v * 5 + (BAYER[(y % 8) * 8 + (x % 8)]! + 0.5) / 64 - 0.25));
        if (i > 0) put(x, y, tone[i]!);
      }
    }
    g.putImageData(picture, 0, 0);
  }
  function tick() {
    timer = undefined;
    if (!seen || document.hidden || reducedMotion.matches) return;
    step++;
    const goal = over ? 1 : 0.25;
    push += (goal - push) * (goal > push ? 0.4 : 0.09);
    draw();
    wake();
  }
  function wake() {
    if (!timer && picture && seen && !document.hidden && !reducedMotion.matches) timer = setTimeout(tick, TICK);
  }

  el.addEventListener('pointerenter', () => {
    over = true;
  });
  el.addEventListener('pointerleave', () => {
    over = false;
  });
  addEventListener(
    'scroll',
    () => {
      push = Math.min(1.4, push + Math.abs(scrollY - last) / 500);
      last = scrollY;
    },
    { passive: true },
  );
  document.addEventListener('visibilitychange', wake);
  reducedMotion.addEventListener('change', () => {
    push = 0.4;
    if (picture) draw();
    wake();
  });
  new IntersectionObserver(([e]) => {
    seen = e?.isIntersecting ?? false;
    wake();
  }).observe(hero);
  if (reducedMotion.matches) push = 0.4;
  void document.fonts.ready.then(() => {
    fit();
    new ResizeObserver(fit).observe(wrap);
  });
}
