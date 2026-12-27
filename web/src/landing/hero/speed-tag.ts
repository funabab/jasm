import { bayerThreshold8x8 } from '../../shared/bayer.ts';
import { getContext2d } from '../../shared/canvas.ts';
import { $ } from '../../shared/dom.ts';
import { reducedMotion } from '../../shared/media-queries.ts';

type Rgb = readonly [red: number, green: number, blue: number];
interface TextShape {
  textLeft: number[];
  columns: number;
  rows: number;
  top: number;
  dotPx: number;
}

const NOT_DRAWN: Rgb = [0, 0, 0];
const GREYS: readonly Rgb[] = [
  NOT_DRAWN,
  [48, 48, 48],
  [74, 74, 74],
  [108, 108, 108],
  [150, 150, 150],
  [196, 196, 196],
];
const REDS: readonly Rgb[] = [NOT_DRAWN, [58, 34, 33], [92, 50, 47], [130, 66, 62], [164, 80, 75], [190, 92, 86]];
const SLANT = Math.tan((11 * Math.PI) / 180);
const STEP_MS = 83;
const LETTER_ALPHA = 90;
const FIRST_LETTER_SHARE_OF_HEIGHT = 0.45;
const GAP = 0;

const FULL_SPEED = 1;
const CALM_SPEED = 0.25;
const STILL_SPEED = 0.4;
const MAX_SPEED = 1.4;
const SCROLL_PX_TO_FULL_SPEED = 500;

const randomOf = (a: number, b: number) => {
  const noise = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return noise - Math.floor(noise);
};

function streakOfEachRow(rows: number): number[] {
  let streak = 0;
  return Array.from({ length: rows }, (_, row) => {
    const place = row % 5;
    if (place === 1 || place === 4) return GAP;
    if (place === 0 || place === 2) streak++;
    return streak;
  });
}

function firstLetterOnly(textLeft: number[], rows: number): number[] {
  const leftmost = Math.min(...textLeft);
  return textLeft.map((left) => (left - leftmost < rows * FIRST_LETTER_SHARE_OF_HEIGHT ? left : 0));
}

function measureText(tag: HTMLElement, hero: HTMLElement, text: Text): TextShape | null {
  const tagBox = tag.getBoundingClientRect();
  const heroBox = hero.getBoundingClientRect();
  if (!tagBox.width) return null;
  const style = getComputedStyle(tag);
  const fontSize = parseFloat(style.fontSize);
  const dotPx = Math.max(2, Math.round((fontSize / 40) * devicePixelRatio) / devicePixelRatio);
  const top = Math.floor((tagBox.top - heroBox.top) / dotPx) * dotPx;
  const columns = Math.ceil((tagBox.right - heroBox.left) / dotPx) + 2;
  const rows = Math.ceil(tagBox.height / dotPx) + 2;
  const canvas = Object.assign(document.createElement('canvas'), { width: columns, height: rows });
  const context = getContext2d(canvas, { willReadFrequently: true });
  context.font = `${style.fontWeight} ${fontSize}px ${style.fontFamily}`;
  const ascent = context.measureText('B').fontBoundingBoxAscent;
  const range = document.createRange();
  for (let i = 0; i < text.length; i++) {
    range.setStart(text, i);
    range.setEnd(text, i + 1);
    const box = range.getBoundingClientRect();
    const left = box.left - heroBox.left + (box.height * SLANT) / 2;
    const letterTop = box.top - heroBox.top - top;
    const middle = letterTop + box.height / 2;
    context.setTransform(1 / dotPx, 0, -SLANT / dotPx, 1 / dotPx, (middle * SLANT) / dotPx, 0);
    context.fillText(text.data.charAt(i), left, letterTop + ascent);
  }
  const pixels = context.getImageData(0, 0, columns, rows).data;
  const textLeft = Array.from({ length: rows }, (_, y) => {
    let x = 0;
    while (x < columns && pixels[(y * columns + x) * 4 + 3]! < LETTER_ALPHA) x++;
    return x;
  });
  return { textLeft, columns, rows, top, dotPx };
}

export function startSpeedTag(tag: HTMLElement): void {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  const hero = tag.closest<HTMLElement>('.hero');
  const wrap = tag.closest('.wrap');
  if (!hero || !wrap) throw new Error('the speed tag is not in the hero');
  canvas.className = 'streaks';
  canvas.setAttribute('aria-hidden', 'true');
  $('.wrap', hero).before(canvas);

  let columns = 0;
  let rows = 0;
  let textLeft: number[] = [];
  let streaks: number[] = [];
  let image: ImageData | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let isVisible = true;
  let isPointedAt = false;
  let step = 0;
  let speed = reducedMotion.matches ? STILL_SPEED : FULL_SPEED;
  let lastScrollY = scrollY;

  const fit = () => {
    const text = tag.firstChild;
    if (!context || !(text instanceof Text)) return;
    const shape = measureText(tag, hero, text);
    if (!shape) return;
    const { top, dotPx } = shape;
    ({ columns, rows } = shape);
    canvas.width = columns;
    canvas.height = rows;
    Object.assign(canvas.style, { top: `${top}px`, width: `${columns * dotPx}px`, height: `${rows * dotPx}px` });
    textLeft = firstLetterOnly(shape.textLeft, rows);
    streaks = streakOfEachRow(rows);
    image = context.createImageData(columns, rows);
    draw();
    scheduleStep();
  };

  function drawStreakRow(pixels: Uint8ClampedArray, y: number, streak: number, left: number) {
    const character = randomOf(streak, 1);
    const tones = streak % 4 === 2 ? REDS : GREYS;
    const travelled = step * (2 + Math.floor(character * 3));
    const length = (0.45 + character * 0.8) * (30 + speed * 60);
    const gustLength = 5 + Math.floor(character * 9);
    for (let x = left - 2; x >= 0; x--) {
      const distance = (left - x) / length;
      if (distance >= 1) break;
      const gust = randomOf(Math.floor((x + travelled) / gustLength), streak + 11);
      const brightness = (1 - distance) * (0.35 + 0.95 * gust);
      const level = Math.min(5, Math.floor(brightness * 5 + bayerThreshold8x8(x, y) - 0.25));
      if (level <= 0) continue;
      const tone = tones[level]!;
      const at = (y * columns + x) * 4;
      pixels[at] = tone[0];
      pixels[at + 1] = tone[1];
      pixels[at + 2] = tone[2];
      pixels[at + 3] = 255;
    }
  }

  function draw() {
    if (!context || !image) return;
    image.data.fill(0);
    for (let y = 0; y < rows; y++) {
      const streak = streaks[y]!;
      if (streak !== GAP) drawStreakRow(image.data, y, streak, textLeft[y]!);
    }
    context.putImageData(image, 0, 0);
  }

  const mayMove = () => isVisible && !document.hidden && !reducedMotion.matches;

  function advance() {
    timer = undefined;
    if (!mayMove()) return;
    step++;
    const target = isPointedAt ? FULL_SPEED : CALM_SPEED;
    speed += (target - speed) * (target > speed ? 0.4 : 0.09);
    draw();
    scheduleStep();
  }

  function scheduleStep() {
    if (!timer && image && mayMove()) timer = setTimeout(advance, STEP_MS);
  }

  tag.addEventListener('pointerenter', () => {
    isPointedAt = true;
  });
  tag.addEventListener('pointerleave', () => {
    isPointedAt = false;
  });
  addEventListener(
    'scroll',
    () => {
      speed = Math.min(MAX_SPEED, speed + Math.abs(scrollY - lastScrollY) / SCROLL_PX_TO_FULL_SPEED);
      lastScrollY = scrollY;
    },
    { passive: true },
  );
  document.addEventListener('visibilitychange', scheduleStep);
  reducedMotion.addEventListener('change', () => {
    speed = STILL_SPEED;
    draw();
    scheduleStep();
  });
  new IntersectionObserver(([entry]) => {
    isVisible = entry?.isIntersecting ?? false;
    scheduleStep();
  }).observe(hero);
  void document.fonts.ready.then(() => {
    fit();
    new ResizeObserver(fit).observe(wrap);
  });
}
