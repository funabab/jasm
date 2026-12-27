// The features board: a picture before and after an upscaler, a controller, and six drawings.
import { dissolve } from '../shared/dither.ts';
import { reducedMotion } from '../shared/media-queries.ts';
import { Gamepads, controllerBrand } from '../emulator/player/gamepads.ts';
import { createControllerDrawing } from '../shared/controller-drawing.ts';
import { ART, pen, W, H } from './feature-drawings.ts';
import type { Art, Pen } from './feature-drawings.ts';
import { getContext2d } from '../shared/canvas.ts';
import {
  DEFAULT_UPSCALER,
  UPSCALER_OPTIONS,
  toUpscalerId,
  findUpscaler,
} from '../emulator/picture/upscaler-options.ts';
import type { UpscalerId, UpscalerInfo } from '../emulator/picture/upscaler-options.ts';
import type { openGamePicture as opens } from '../emulator/picture/game-picture.ts';
import { oneOf } from '../shared/guards.ts';
import { $, $$, getElementOf } from '../shared/dom.ts';
import { createChooser, createDivider } from '../shared/comparison.ts';

// ---------------------------------------------------------------- the comparison
/** A still picture as the game drew it, and right of a line drawn large by the player's own upscalers. */
const ARROWS: Record<string, readonly [x: number, y: number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};
function comparison(cell: HTMLElement) {
  const stage = $('.halves', cell);
  const own = getElementOf(HTMLImageElement, 'img', stage);
  const made = $('.made', stage);
  const large = getElementOf(HTMLCanvasElement, 'canvas', made);
  const say = $('.look-say', cell);
  const whole = $('.whole', cell);
  const frame = $('i', whole);
  const zooms = $$('[data-zoom]', cell);
  const looks = UPSCALER_OPTIONS.filter((l) => l.id !== 'pixels'); // that one is on the left
  let zoom = 2;
  let x = 0.38;
  let y = 0.64;
  let split = 0.5;
  let screen: ReturnType<typeof opens> | null = null;
  let chosen: UpscalerId = DEFAULT_UPSCALER;
  const info = (id: UpscalerId) => findUpscaler(id) ?? UPSCALER_OPTIONS[0];
  const words = (l: UpscalerInfo) => (l.by ? `${l.short} By ${l.by}.` : l.short);
  const crisp = (v: number) => Math.round(v * devicePixelRatio) / devicePixelRatio;
  const wide = () => Math.max(stage.clientWidth, stage.clientHeight * 1.5) * zoom; // of the whole picture
  function place() {
    const stageW = stage.clientWidth;
    const stageH = stage.clientHeight;
    const w = wide();
    const h = w / 1.5;
    const half = [stageW / w / 2, stageH / h / 2] as const;
    x = Math.min(1 - half[0], Math.max(half[0], x));
    y = Math.min(1 - half[1], Math.max(half[1], y));
    for (const el of [own, large])
      Object.assign(el.style, {
        width: `${w}px`,
        height: `${h}px`,
        transform: `translate(${crisp(stageW / 2 - x * w)}px, ${crisp(stageH / 2 - y * h)}px)`,
      });
    made.style.clipPath = `inset(0 0 0 ${split * 100}%)`;
    Object.assign(frame.style, {
      left: `${(x - half[0]) * 100}%`,
      top: `${(y - half[1]) * 100}%`,
      width: `${half[0] * 200}%`,
      height: `${half[1] * 200}%`,
    });
  }
  // At the size it is shown, as in the player, up to a limit for the memory it takes. The limit is not a
  // whole number: at one, Smooth is the same picture as the original.
  function fit() {
    const k = Math.min(10.5, (wide() * devicePixelRatio) / 240);
    screen?.resize(Math.round(240 * k), Math.round(160 * k));
  }
  async function open() {
    const { openGamePicture: openScreen } = await import('../emulator/picture/game-picture.ts');
    await own.decode();
    const w = own.naturalWidth;
    const h = own.naturalHeight;
    const g = getContext2d(Object.assign(document.createElement('canvas'), { width: w, height: h }));
    g.drawImage(own, 0, 0);
    const px = g.getImageData(0, 0, w, h).data;
    for (let i = 0; i < px.length; i += 4) [px[i], px[i + 2]] = [px[i + 2]!, px[i]!]; // blue first, as from the emulator
    screen = openScreen(large, chosen, (using, why) => {
      large.style.imageRendering = using === 'pixels' ? 'pixelated' : 'auto';
      say.textContent = why
        ? `${info(chosen).name} does not work in this browser. This is ${info(using).name}.`
        : words(info(chosen));
    });
    fit();
    screen.showFrame(new Uint8Array(px.buffer), w, h);
  }
  $('.upscalers', cell).append(
    createChooser({
      items: looks.map((l) => [l.id, l.name, l.by]),
      value: chosen,
      label: 'Upscaler',
      onChange(id) {
        chosen = toUpscalerId(id);
        say.textContent = words(info(chosen));
        screen?.setOptions({ upscaler: chosen });
      },
    }),
  );
  createDivider(stage, 'The line between the original and the upscaled picture', (v) => {
    split = v;
    place();
  });
  for (const b of zooms)
    b.addEventListener('click', () => {
      zoom = Number(b.dataset.zoom);
      for (const o of zooms) o.setAttribute('aria-pressed', String(o === b));
      place();
      fit();
    });
  const go = (nx: number, ny: number) => {
    x = nx;
    y = ny;
    place();
  };
  const point = (e: PointerEvent) => {
    const r = whole.getBoundingClientRect();
    go((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  };
  whole.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    whole.setPointerCapture(e.pointerId);
    point(e);
  });
  whole.addEventListener('pointermove', (e) => {
    if (whole.hasPointerCapture(e.pointerId)) point(e);
  });
  whole.addEventListener('keydown', (e) => {
    const d = ARROWS[e.key];
    if (d) {
      e.preventDefault();
      go(x + d[0] * 0.05, y + d[1] * 0.07);
    }
  });
  new ResizeObserver(() => {
    place();
    fit();
  }).observe(stage);
  place();
  new IntersectionObserver(
    ([e], io) => {
      if (e?.isIntersecting) {
        io.disconnect();
        open().catch((why) => console.warn('The upscalers did not load:', why));
      }
    },
    { rootMargin: '600px' },
  ).observe(stage);
}

// ---------------------------------------------------------------- the drawings
/** The width of a drawing in CSS pixels: whole pixels of the display for each square, up to `most`. */
function snug(canvas: HTMLElement, cols: number, most: number) {
  const place = canvas.parentElement;
  if (!place) return;
  const fit = () => {
    if (!canvas.isConnected) return seen.disconnect(); // another one has taken its place
    const d = devicePixelRatio || 1;
    const w = Math.min(most * cols, canvas.parentElement?.clientWidth ?? 0);
    if (w) canvas.style.width = `${(Math.max(1, Math.floor((w * d) / cols + 0.01)) * cols) / d}px`;
  };
  const seen = new ResizeObserver(fit);
  seen.observe(place);
  fit();
}
const STEP = 83;
/** A feature's drawing. It moves once when it is first seen, and again when it is pointed at or touched. */
class Drawing {
  c: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private pen: Pen;
  private art: Art;
  private timer: ReturnType<typeof setTimeout> | undefined;
  constructor(canvas: HTMLCanvasElement) {
    const g = getContext2d(canvas);
    const art = ART[canvas.dataset.art ?? ''];
    if (!art) throw new Error(`there is no drawing ${canvas.dataset.art}`);
    g.scale(3, 3);
    this.c = canvas;
    this.g = g;
    this.pen = pen(g);
    this.art = art;
    this.show(-1);
    snug(canvas, W, 3);
    const cell = canvas.closest('article');
    for (const e of ['pointerenter', 'pointerdown']) cell?.addEventListener(e, () => this.play());
  }
  private show(t: number): void {
    this.g.clearRect(0, 0, W, H);
    this.art.draw(this.pen, t);
  }
  play(): void {
    if (this.timer || reducedMotion.matches) return;
    let t = 0;
    const next = () => {
      const on = t < this.art.time;
      this.show(on ? t++ : -1);
      this.timer = on ? setTimeout(next, STEP) : undefined;
    };
    next();
  }
}
// What the controller does by itself: steps of 83 ms, and the inputs that are down meanwhile.
const PLAYED: readonly (readonly [steps: number, ...down: string[]])[] = [
  [8, 'l-right'],
  [2, 'l-right', 'b0'],
  [7, 'l-right'],
  [2, 'l-right', 'b0'],
  [3, 'l-right', 'l-up'],
  [5],
  [2, 'b2'],
  [2],
  [2, 'b2'],
  [3],
  [4, 'b15'],
  [2],
  [3, 'b13'],
  [2, 'b13', 'b1'],
  [4],
  [7, 'l-left', 'b7'],
  [2, 'l-left', 'b7', 'b0'],
  [4, 'l-left'],
  [4],
  [2, 'b3'],
  [3],
  [6, 'r-right'],
  [4, 'r-up'],
  [4],
  [3, 'b4'],
  [3, 'b5'],
  [6],
  [2, 'b9'],
  [8],
];
type Make = ReturnType<typeof controllerBrand>;
const LIKE: Record<Make, string> = {
  PlayStation: 'DualShock',
  Xbox: 'Xbox',
  Nintendo: 'Pro Controller',
  Controller: '',
}; // names that `brand` knows them by
const isMake = oneOf<Make>('PlayStation', 'Xbox', 'Nintendo', 'Controller');
const REST = 6000;
/** The controller of the settings. It plays by itself while it is in sight; one that the visitor holds
 *  takes over, in its own shape, until nothing was pressed for a while. */
function controller(cell: HTMLElement) {
  const place = $('.pad-place', cell);
  const keys = $$('[data-make]', cell);
  let pic: ReturnType<typeof createControllerDrawing>;
  let make: Make | undefined;
  let seen = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let at = 0;
  let own = -Infinity;
  const show = (m: Make) => {
    if (m === make) return;
    make = m;
    pic = createControllerDrawing(LIKE[m]);
    place.replaceChildren(pic.el);
    snug(pic.el, 113, 6);
    for (const k of keys) k.setAttribute('aria-pressed', String(k.dataset.make === m));
  };
  const next = () => {
    timer = undefined;
    if (!seen || reducedMotion.matches) return;
    const wait = own + REST - performance.now();
    if (wait > 0) {
      timer = setTimeout(next, wait);
      return;
    }
    const [n, ...on] = PLAYED[at++ % PLAYED.length] ?? [1];
    pic.showPressed(on);
    timer = setTimeout(next, n * STEP);
  };
  for (const k of keys)
    k.addEventListener('click', () => {
      if (isMake(k.dataset.make)) show(k.dataset.make);
    });
  show('PlayStation');
  const pads: Gamepads = new Gamepads(
    () => {
      if (seen) {
        own = performance.now();
        pic.showPressed(pads.heldSince.keys());
      }
    },
    (pad) => {
      if (pad) show(controllerBrand(pad.id));
      else {
        own = -Infinity;
        pic.showPressed([]);
      }
    },
  );
  new IntersectionObserver(([e]) => {
    seen = e?.isIntersecting ?? false;
    if (seen && !timer) next();
  }).observe(place);
}

// The cells come one after the other in the order they are read, and in each the drawing, its title and
// its text. What is seen later, on a phone or by a slow scroll, comes when it is seen.
const CELL = 110;
const PART = 90;
/** What comes when it is seen: `after` how many others of its cell, and how. */
interface Arrival {
  cell: { from?: number };
  after: number;
  come: () => void;
}
function arrivals(all: Drawing[]) {
  if (reducedMotion.matches) return;
  const parts = new Map<Element, Arrival>();
  let last = -Infinity;
  const io = new IntersectionObserver(
    (entries) => {
      const now = performance.now();
      for (const e of entries)
        if (e.isIntersecting) {
          const part = parts.get(e.target);
          if (!part) continue;
          const { cell, after, come } = part;
          io.unobserve(e.target);
          cell.from ??= last = Math.max(now, last + CELL);
          setTimeout(come, Math.max(0, cell.from + after * PART - now));
        }
    },
    { threshold: 0.5 },
  );
  all.forEach((d, n) => {
    const cell: Arrival['cell'] = {};
    const add = (el: Element, after: number, come: () => void) => {
      parts.set(el, { cell, after, come });
      io.observe(el);
    };
    // What is already on the screen stays there.
    const later = d.c.getBoundingClientRect().top > innerHeight;
    const begin = () => setTimeout(() => d.play(), 350 + (n % 3) * 450);
    if (later) d.c.style.opacity = '0';
    add(d.c, 0, () => {
      if (later) dissolve(d.c, true, 280);
      begin();
    });
    if (later)
      $$('h3, p', d.c.closest('article') ?? d.c).forEach((el, i) => {
        el.style.opacity = '0';
        add(el, i + 1, () => void dissolve(el, true, 280));
      });
  });
}
export function start(board: HTMLElement): void {
  comparison($('.picture', board));
  controller($('.by-pad', board));
  arrivals(
    [...board.querySelectorAll('[data-art]')].filter((c) => c instanceof HTMLCanvasElement).map((c) => new Drawing(c)),
  );
}
