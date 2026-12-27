// The footer is a game too: a snake on the page's name. By itself it goes for the nearest dots and
// eats the letters; it follows the pointer or a tap, and with the field in focus the arrow keys
// steer it as on an old phone. What it ate comes back after a while. Steered into itself, it falls
// to pieces and starts again. Out of sight it stops and goes back to its beginning; in a hidden tab
// it only stops. Under reduced motion it moves only when it is steered.
import { reducedMotion } from '../shared/media-queries.ts';
import { getContext2d } from '../shared/canvas.ts';
import { isNumber } from '../shared/guards.ts';
import { readItem, writeItem, localStore } from '../emulator/storage/web-storage.ts';
import { $, getElementOf } from '../shared/dom.ts';
import { FONT } from './footer-font.ts';
const TICK = 95;
const START = 5;
const MOST = 46;
const BACK = 190; // a dot is back after so many ticks
type Cell = readonly [x: number, y: number];
/** A piece of one that fell apart, on its way. */
interface Bit {
  x: number;
  y: number;
  v: number;
  d: number;
  red: boolean;
}
const DIRS: Record<string, Cell> = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

export function start(foot: HTMLElement): void {
  const canvas = getElementOf(HTMLCanvasElement, '.snake', foot);
  const g = getContext2d(canvas);
  const how = $('.snake-how', foot);
  const score = $('.snake-score', foot);
  const coarse = matchMedia('(pointer: coarse)').matches;
  how.textContent = coarse
    ? 'Tap where the snake should go.'
    : 'Point where the snake should go, or click and use the arrow keys.';
  let cols = 0;
  let rows = 0;
  let cell = 0;
  let dpr = 1;
  let left = 0;
  let food = new Int16Array(0);
  let snake: Cell[] = [];
  let dir: Cell = [1, 0];
  let turns: Cell[] = [];
  let grow = 0;
  let ate = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let seen = false;
  let mode: 'auto' | 'point' | 'keys' = 'auto';
  let aim: Cell | null = null;
  let bits: Bit[] = [];
  let best = readItem(localStore, 'snake-best', isNumber) ?? 0;
  let down = 0;
  let flash = 0;
  const at = (x: number, y: number) => y * cols + x;
  const wrap = (v: number, m: number) => ((v % m) + m) % m;

  /** Where the head is. A snake in pieces has none, and nobody asks then. */
  const head = (): Cell => snake[0] ?? [0, 0];

  function fit() {
    const w = canvas.clientWidth;
    const lines = w < 640 ? ['BLOODY', 'JASM'] : ['BLOODY JASM'];
    const wide = Math.max(...lines.map((l) => l.length * 6 - 1));
    if (!w) return;
    cell = Math.floor(Math.min($('.snake-line', foot).clientWidth / wide, w / (wide + 3), 13));
    cols = Math.ceil(w / cell);
    rows = lines.length * 9 - 2 + 6;
    left = Math.round((w - cols * cell) / 2);
    dpr = Math.min(2, devicePixelRatio || 1);
    canvas.style.height = `${rows * cell}px`;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(rows * cell * dpr);
    food = new Int16Array(cols * rows).fill(-1); // -1 bare, 0 a dot, more: ticks until it is back
    lines.forEach((l, k) => {
      const x0 = Math.floor((cols - (l.length * 6 - 1)) / 2);
      [...l].forEach((ch, i) =>
        FONT[ch]?.forEach((r, y) =>
          [...r].forEach((v, x) => {
            if (v === '1') food[at(x0 + i * 6 + x, 3 + k * 9 + y)] = 0;
          }),
        ),
      );
    });
    born();
    draw();
  }
  function born() {
    const y = rows - 2;
    snake = Array.from({ length: START }, (_, i): Cell => [wrap(3 - i, cols), y]);
    dir = [1, 0];
    turns = [];
    grow = ate = 0;
  }
  const body = (x: number, y: number, but = 1) =>
    snake.some(([a, b], i) => i < snake.length - but && a === x && b === y);

  /** The first step of the shortest way to what `is` names, round its own body. */
  function way(is: (x: number, y: number) => boolean): Cell | null {
    const [hx, hy] = head();
    const first = at(hx, hy);
    const from = new Map<number, number | null>([[first, null]]);
    const line: Cell[] = [[hx, hy]];
    const shut = new Set(snake.slice(0, -1).map(([x, y]) => at(x, y)));
    // The line grows while it is gone through.
    for (const [x, y] of line) {
      if (at(x, y) !== first && is(x, y)) {
        let k = at(x, y);
        let p = from.get(k);
        while (p != null && p !== first) {
          k = p;
          p = from.get(k);
        }
        return [k % cols, Math.floor(k / cols)];
      }
      for (const d of [dir, ...Object.values(DIRS)]) {
        const a = x + d[0];
        const b = y + d[1];
        const k = at(a, b);
        if (a < 0 || b < 0 || a >= cols || b >= rows || from.has(k) || shut.has(k)) continue;
        from.set(k, at(x, y));
        line.push([a, b]);
      }
    }
    return null;
  }
  function think(): boolean {
    const [hx, hy] = head();
    if (mode === 'keys') {
      let t: Cell | undefined;
      while ((t = turns.shift()))
        if (t[0] !== -dir[0] || t[1] !== -dir[1]) {
          dir = t;
          break;
        }
      return true;
    }
    let to: Cell | null = null;
    const goal = aim;
    if (mode === 'point' && goal) {
      if (goal[0] === hx && goal[1] === hy) {
        if (coarse) {
          mode = 'auto';
          aim = null;
        } else return false;
      } else to = way((x, y) => x === goal[0] && y === goal[1]);
    }
    to ??= way((x, y) => food[at(x, y)] === 0) ?? way(() => true);
    if (!to) {
      fall();
      return false;
    }
    dir = [to[0] - hx, to[1] - hy];
    return true;
  }
  function fall() {
    bits = snake.map(([x, y], i) => ({ x, y, v: -Math.random() * 0.9, d: (Math.random() - 0.5) * 0.7, red: !i }));
    down = 16;
    snake = [];
    ate = 0;
  }
  function step() {
    timer = undefined;
    if (!food.length) return;
    for (let i = 0; i < food.length; i++) if (food[i]! > 0) food[i]!--;
    if (flash) flash--;
    if (down) {
      for (const b of bits) {
        b.v += 0.28;
        b.x += b.d;
        b.y += b.v;
      }
      if (!--down) {
        bits = [];
        born();
      }
    } else if (think()) {
      const [hx, hy] = head();
      const x = wrap(hx + dir[0], cols);
      const y = wrap(hy + dir[1], rows);
      if (body(x, y)) fall();
      else {
        snake.unshift([x, y]);
        if (food[at(x, y)] === 0) {
          food[at(x, y)] = BACK;
          ate++;
          if (ate % 4 === 0 && snake.length < MOST) grow++;
          if (mode === 'keys' && ate > best) {
            best = ate;
            writeItem(localStore, 'snake-best', best);
          }
          if (!food.includes(0)) {
            flash = 8;
            food.forEach((f, i) => {
              if (f > 0) food[i] = 8;
            });
          }
        }
        if (grow) grow--;
        else snake.pop();
      }
    }
    draw();
    wake();
  }
  function square(x: number, y: number, c: string, s = 0.72) {
    const k = cell * s;
    g.fillStyle = c;
    g.fillRect(
      Math.round(left + x * cell + (cell - k) / 2),
      Math.round(y * cell + (cell - k) / 2),
      Math.round(k),
      Math.round(k),
    );
  }
  function draw() {
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++) {
        const f = food[at(x, y)]!;
        if (f === 0) square(x, y, flash % 2 ? '#d0d0d0' : '#5e5e5e');
        else if (f > 0 && f < 24) square(x, y, f > 12 ? '#333333' : '#464646', f > 12 ? 0.4 : 0.56);
        else square(x, y, '#2a2a2a', 0.2);
      }
    if (aim && mode === 'point') {
      const [x, y] = aim;
      for (const [a, b] of [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ] as const)
        square(x + a, y + b, '#8a4541', 0.32);
    }
    const GREY = ['#e0e0e0', '#cccccc', '#b4b4b4', '#9c9c9c', '#868686', '#707070'];
    for (let i = snake.length - 1; i > 0; i--) {
      const here = snake[i];
      const next = snake[i - 1];
      const c = GREY[Math.min(5, Math.floor((i / snake.length) * 6))];
      if (!here || !next || !c) continue;
      const [x, y] = here;
      const [a, b] = next;
      square(x, y, c, 0.86);
      if (Math.abs(a - x) + Math.abs(b - y) === 1) square((x + a) / 2, (y + b) / 2, c, 0.6);
    }
    if (snake.length) {
      // the head: red, with two eyes that look where it goes
      const [x, y] = head();
      square(x, y, '#be5c56', 1);
      const e = 0.24;
      const [dx, dy] = dir;
      for (const s of [-1, 1])
        square(x + dx * 0.14 + (dy ? s * 0.24 : 0), y + dy * 0.14 + (dx ? s * 0.24 : 0), '#191919', e);
    }
    for (const b of bits) if (b.y < rows) square(b.x, b.y, b.red ? '#be5c56' : '#9c9c9c', 0.8);
    score.textContent = `${ate} eaten${mode === 'keys' ? ` · Best ${best}` : ''}`;
  }
  /** Stops it and puts everything back to the beginning; only the best score stays. */
  function reset() {
    clearTimeout(timer);
    timer = undefined;
    canvas.blur(); // the arrow keys are the page's again
    mode = 'auto';
    aim = null;
    bits = [];
    down = flash = 0;
    if (food.length) {
      food.forEach((f, i) => {
        if (f > 0) food[i] = 0;
      });
      born();
      draw();
    }
  }
  const lively = () => mode !== 'auto' || !reducedMotion.matches || down;
  function wake() {
    if (!timer && seen && !document.hidden && lively()) timer = setTimeout(step, TICK);
  }
  const cellAt = (e: MouseEvent): Cell => {
    const r = canvas.getBoundingClientRect();
    return [
      Math.min(cols - 1, Math.max(0, Math.floor((e.clientX - r.left - left) / cell))),
      Math.min(rows - 1, Math.max(0, Math.floor((e.clientY - r.top) / cell))),
    ];
  };
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse' && mode !== 'keys') {
      mode = 'point';
      aim = cellAt(e);
      wake();
    }
  });
  canvas.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'mouse' && mode === 'point') {
      mode = 'auto';
      aim = null;
    }
  });
  canvas.addEventListener('click', (e) => {
    mode = 'point';
    aim = cellAt(e);
    wake();
  });
  canvas.addEventListener('keydown', (e) => {
    const d = DIRS[e.key];
    if (!d) return;
    e.preventDefault();
    if (mode !== 'keys') {
      mode = 'keys';
      aim = null;
      ate = 0;
    }
    if (turns.length < 3) turns.push(d);
    wake();
  });
  canvas.addEventListener('blur', () => {
    if (mode === 'keys') mode = 'auto';
  });
  new IntersectionObserver((all) => {
    const was = seen;
    seen = all.at(-1)?.isIntersecting ?? false;
    if (seen) wake();
    else if (was) reset();
  }).observe(canvas);
  document.addEventListener('visibilitychange', wake);
  reducedMotion.addEventListener('change', wake);
  let w = 0;
  new ResizeObserver(() => {
    if (canvas.clientWidth !== w) {
      w = canvas.clientWidth;
      fit();
    }
  }).observe(canvas);
  fit();
}
