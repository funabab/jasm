import { bayerThreshold } from '../shared/bayer.ts';
import { createCanvas, dissolve } from '../shared/dither.ts';
import { reducedMotion } from '../shared/media-queries.ts';

const setPagePicture = (property: string, canvas: HTMLCanvasElement, el = document.documentElement) =>
  el.style.setProperty(property, `url(${canvas.toDataURL()})`);

export function setBarFront(): void {
  const DOT = 4;
  const COLUMNS = 24;
  const ROWS = 6;
  const { canvas, context } = createCanvas();
  canvas.width = COLUMNS * DOT;
  canvas.height = ROWS * DOT;
  for (let y = 0; y < ROWS; y++)
    for (let x = 0; x < COLUMNS; x++)
      if (1 - x / (COLUMNS - 1) > bayerThreshold(x, y)) context.fillRect(x * DOT, y * DOT, DOT, DOT);
  setPagePicture('--front', canvas);
}

export function setScrollFade(): void {
  const DOT = 4;
  const COLUMNS = 4;
  const ROWS = 8;
  const { canvas, context } = createCanvas();
  canvas.width = COLUMNS * DOT;
  canvas.height = ROWS * DOT;
  for (let y = 0; y < ROWS; y++)
    for (let x = 0; x < COLUMNS; x++)
      if (1 - (y + 0.5) / ROWS > bayerThreshold(x, y)) context.fillRect(x * DOT, y * DOT, DOT, DOT);
  setPagePicture('--fade', canvas);
}

const backgroundOf = (el: Element) =>
  (getComputedStyle(el).backgroundColor.match(/\d+/g) ?? []).slice(0, 3).map(Number);

export function blendSectionEdges(): void {
  const DOT = 6;
  const COLUMNS = 4;
  const ROWS = 16;
  const SHADES = 5;
  const sections = [...document.querySelectorAll<HTMLElement>('main > section')];
  sections.slice(1).forEach((section, i) => {
    const above = sections[i];
    if (!above) return;
    const from = backgroundOf(above);
    const to = backgroundOf(section);
    const { canvas, context } = createCanvas();
    canvas.width = COLUMNS * DOT;
    canvas.height = ROWS * DOT;
    for (let y = 0; y < ROWS; y++)
      for (let x = 0; x < COLUMNS; x++) {
        const share = Math.min(SHADES, Math.floor(((y + 0.5) / ROWS) * SHADES + bayerThreshold(x, y))) / SHADES;
        const colour = from.map((v, channel) => Math.round(v + ((to[channel] ?? 0) - v) * share));
        context.fillStyle = `rgb(${colour.join()})`;
        context.fillRect(x * DOT, y * DOT, DOT, DOT);
      }
    setPagePicture('--edge', canvas, section);
  });
}

export function revealOnScroll(root: ParentNode = document): void {
  if (reducedMotion.matches) return;
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries)
        if (entry.isIntersecting) {
          observer.unobserve(entry.target);
          if (entry.target instanceof HTMLElement) dissolve(entry.target, true, 560);
        }
    },
    { rootMargin: '0px 0px -12% 0px' },
  );
  for (const el of root.querySelectorAll<HTMLElement>('[data-come]'))
    if (el.getBoundingClientRect().top > innerHeight) {
      el.style.opacity = '0';
      observer.observe(el);
    }
}
