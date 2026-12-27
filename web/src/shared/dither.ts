// The page's one way of coming, going and changing: by dots, on the same 4 x 4 pattern as the
// pictures, large enough to see, and in steps of 70 ms, never gliding.
//   dissolve(el, true|false, ms)  an element comes or goes, a few dots at a time
//   wipe(button)                  a button lights up in dots, by way of two greys, from the pointer
//   reveal(root)                  every [data-come] in root comes when it is first seen
//   fade()                        the lower edge of the bar at the top, in dots
//   edge()                        one section's shade goes over into the next, in dots
import type { Pair } from '../emulator/player/rotation.ts';

export const reduced = matchMedia('(prefers-reduced-motion: reduce)');
export const TICK = 70;
/** Where the mouse is in the window, known from the page's first moment: a section may come to a mouse at rest. */
export const mouse: { at: Pair | null } = { at: null };
addEventListener(
  'pointermove',
  (e) => {
    if (e.pointerType === 'mouse') mouse.at = [e.clientX, e.clientY];
  },
  { passive: true, capture: true },
);
document.documentElement.addEventListener('pointerleave', () => {
  mouse.at = null;
});
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const DOT = 4; // the side of a dot in CSS pixels
let masks: string[] | undefined;
function blank(): { c: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const c = document.createElement('canvas');
  const g = c.getContext('2d');
  if (!g) throw new Error('there is no room for another canvas');
  return { c, g };
}
function tiles(): string[] {
  if (masks) return masks;
  const k = Math.max(1, Math.round(DOT * devicePixelRatio));
  masks = Array.from({ length: 17 }, (_, n) => {
    const { c, g } = blank();
    c.width = c.height = 4 * k;
    BAYER.forEach((b, i) => {
      if (b < n) g.fillRect((i % 4) * k, (i >> 2) * k, k, k);
    });
    return `url(${c.toDataURL()})`;
  });
  return masks;
}
const running = new WeakMap<Element, () => void>();
export function dissolve(el: Element & ElementCSSInlineStyle, come: boolean, ms = 480): Promise<void> {
  running.get(el)?.();
  const end = () => {
    el.style.removeProperty('mask');
    el.style.removeProperty('opacity');
    el.style.removeProperty('visibility');
    if (!come) el.style.visibility = 'hidden';
    running.delete(el);
  };
  if (reduced.matches || ms <= 0) {
    end();
    return Promise.resolve();
  }
  const m = tiles();
  const size = `${(4 * Math.max(1, Math.round(DOT * devicePixelRatio))) / devicePixelRatio}px`;
  const steps = Math.min(8, Math.max(3, Math.round(ms / TICK)));
  return new Promise((ok) => {
    let i = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    running.set(el, () => {
      clearTimeout(timer);
      ok();
    });
    el.style.visibility = 'visible';
    el.style.removeProperty('opacity');
    const step = () => {
      const p = i / steps;
      const n = Math.round((come ? p : 1 - p) * 16);
      if (i++ >= steps) {
        end();
        ok();
        return;
      }
      el.style.mask = `${m[n]} 0 0 / ${size} ${size}`;
      timer = setTimeout(step, ms / steps);
    };
    step();
  });
}

// A lit key goes brighter under its dark words; a dark one only a little lighter, under its light words.
const CELL = 6;
const STEPS = 6;
type Greys = readonly [string, string, string];
const LIT: Greys = ['#c6c6c6', '#d8d8d8', '#ececec'];
const DARK: Greys = ['#484848', '#535353', '#5e5e5e'];
const RED: Greys = ['#ad4b45', '#a2433d', '#973b36'];
const FACES: Record<string, Greys> = { '#b4b4b4': LIT, '#b8544e': RED };
export function wipe(el: HTMLElement): void {
  const c = document.createElement('canvas');
  c.className = 'wipe';
  c.setAttribute('aria-hidden', 'true');
  el.prepend(c);
  const g = c.getContext('2d');
  if (!g) return;
  let n = 0;
  let goal = 0;
  let timer: ReturnType<typeof setTimeout> | 0 = 0;
  let x = 0;
  let y = 0;
  let cols = 0;
  let rows = 0;
  const draw = () => {
    const GREYS = FACES[getComputedStyle(el).getPropertyValue('--face').trim()] ?? DARK;
    g.clearRect(0, 0, cols, rows);
    el.classList.toggle('wiping', n > 0 && n < STEPS);
    el.classList.toggle('wiped', n === STEPS);
    if (!n) return;
    if (n === STEPS) {
      g.fillStyle = GREYS[2];
      g.fillRect(0, 0, cols, rows);
      return;
    }
    // A loose front, ten dots deep; behind its first dots come brighter ones.
    const reach = Math.max(x, cols - x) + 10;
    const at = (n / STEPS) * reach;
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const v = (at - Math.hypot(i - x, j - y)) / 10 - (BAYER[(j % 4) * 4 + (i % 4)]! + 0.5) / 16;
        if (v > 0) {
          g.fillStyle = GREYS[v > 0.7 ? 2 : v > 0.3 ? 1 : 0];
          g.fillRect(i, j, 1, 1);
        }
      }
  };
  function step() {
    n += Math.sign(goal - n);
    draw();
    timer = n === goal ? 0 : setTimeout(step, TICK);
  }
  function go(on: boolean, e?: PointerEvent) {
    if (on === !!goal) return;
    const r = el.getBoundingClientRect();
    cols = Math.ceil(r.width / CELL);
    rows = Math.ceil(r.height / CELL);
    if (c.width !== cols || c.height !== rows) {
      c.width = cols;
      c.height = rows;
      c.style.width = `${cols * CELL}px`;
      c.style.height = `${rows * CELL}px`;
    }
    if (n === 0 || n === STEPS) {
      x = Math.floor(e?.clientX ? (e.clientX - r.left) / CELL : cols / 2);
      y = Math.floor(e?.clientY ? (e.clientY - r.top) / CELL : rows / 2);
    }
    goal = on ? STEPS : 0;
    if (reduced.matches) {
      n = goal;
      draw();
    } else if (!timer) step();
  }
  el.addEventListener('relit', draw); // its face has changed while the light was on
  el.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && go(true, e));
  el.addEventListener('pointerleave', (e) => !el.matches(':focus-visible') && go(false, e));
  el.addEventListener('focus', () => el.matches(':focus-visible') && go(true));
  el.addEventListener('blur', () => go(false));
}
/** The loose front of a growing bar: 24 dots, six tiles of the pattern, full at its left and empty at its right. */
export function front(): void {
  const { c, g } = blank();
  c.width = 96;
  c.height = 24;
  for (let y = 0; y < 6; y++)
    for (let x = 0; x < 24; x++)
      if (1 - x / 23 > (BAYER[(y % 4) * 4 + (x % 4)]! + 0.5) / 16) g.fillRect(x * 4, y * 4, 4, 4);
  document.documentElement.style.setProperty('--front', `url(${c.toDataURL()})`);
}
/** One section's shade goes over into the next through the greys between them, in dots. */
export function edge(): void {
  const shade = (el: Element) => (getComputedStyle(el).backgroundColor.match(/\d+/g) ?? []).slice(0, 3).map(Number);
  const all = [...document.querySelectorAll<HTMLElement>('main > section')];
  all.slice(1).forEach((el, i) => {
    const above = all[i];
    if (!above) return;
    const a = shade(above);
    const b = shade(el);
    const { c, g } = blank();
    const S = 5;
    const R = 16;
    c.width = 4 * 6;
    c.height = R * 6;
    for (let y = 0; y < R; y++)
      for (let x = 0; x < 4; x++) {
        const n = Math.min(S, Math.floor(((y + 0.5) / R) * S + (BAYER[(y % 4) * 4 + x]! + 0.5) / 16)) / S;
        g.fillStyle = `rgb(${a.map((v, k) => Math.round(v + (b[k]! - v) * n)).join()})`;
        g.fillRect(x * 6, y * 6, 6, 6);
      }
    el.style.setProperty('--edge', `url(${c.toDataURL()})`);
  });
}
/** What scrolls under the bar goes in dots: a tile that is full at its top and empty at its foot. */
export function fade(): void {
  const { c, g } = blank();
  c.width = 16;
  c.height = 32;
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 4; x++)
      if (1 - (y + 0.5) / 8 > (BAYER[(y % 4) * 4 + x]! + 0.5) / 16) g.fillRect(x * 4, y * 4, 4, 4);
  document.documentElement.style.setProperty('--fade', `url(${c.toDataURL()})`);
}
export function reveal(root: ParentNode = document): void {
  const all = [...root.querySelectorAll<HTMLElement>('[data-come]')];
  if (reduced.matches) return;
  // Only what is still below the window waits for its turn.
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries)
        if (e.isIntersecting) {
          io.unobserve(e.target);
          if (e.target instanceof HTMLElement) dissolve(e.target, true, 560);
        }
    },
    { rootMargin: '0px 0px -12% 0px' },
  );
  for (const el of all)
    if (el.getBoundingClientRect().top > innerHeight) {
      el.style.opacity = '0';
      io.observe(el);
    }
}
