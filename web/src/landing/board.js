// The features board: a picture before and after an upscaler, and four displays of dots.
import { reduced, dissolve, TICK } from '../../js/dither.js';
import { FONT } from './font.js';
import { LOOKS, named } from '../../js/looks.js';
import { chooser, divider } from '../compare.js';

// ---------------------------------------------------------------- the comparison
/** A still picture as the game drew it, and right of a line drawn large by the player's own upscalers. */
function comparison(cell) {
  const stage = cell.querySelector('.halves'), own = stage.querySelector('img'), made = stage.querySelector('.made'), large = made.firstElementChild;
  const say = cell.querySelector('.look-say'), whole = cell.querySelector('.whole'), frame = whole.querySelector('i'), zooms = [...cell.querySelectorAll('[data-zoom]')];
  const looks = LOOKS.filter((l) => l.id !== 'pixels'); // that one is on the left
  let zoom = 2, x = 0.38, y = 0.64, split = 0.5, screen = null, chosen = looks[0].id;
  const words = (l) => (l.by ? `${l.short} By ${l.by}.` : l.short), crisp = (v) => Math.round(v * devicePixelRatio) / devicePixelRatio;
  const wide = () => Math.max(stage.clientWidth, stage.clientHeight * 1.5) * zoom; // of the whole picture
  function place() {
    const W = stage.clientWidth, H = stage.clientHeight, w = wide(), h = w / 1.5, half = [W / w / 2, H / h / 2];
    x = Math.min(1 - half[0], Math.max(half[0], x)); y = Math.min(1 - half[1], Math.max(half[1], y));
    for (const el of [own, large]) Object.assign(el.style, { width: `${w}px`, height: `${h}px`, transform: `translate(${crisp(W / 2 - x * w)}px, ${crisp(H / 2 - y * h)}px)` });
    made.style.clipPath = `inset(0 0 0 ${split * 100}%)`;
    Object.assign(frame.style, { left: `${(x - half[0]) * 100}%`, top: `${(y - half[1]) * 100}%`, width: `${half[0] * 200}%`, height: `${half[1] * 200}%` });
  }
  // At the size it is shown, as in the player, up to a limit for the memory it takes. The limit is not a
  // whole number: at one, Smooth is the same picture as the original.
  function fit() { const k = Math.min(10.5, (wide() * devicePixelRatio) / 240); screen?.resize(Math.round(240 * k), Math.round(160 * k)); }
  async function open() {
    const { openScreen } = await import('../../js/screen.js');
    await own.decode();
    const w = own.naturalWidth, h = own.naturalHeight, g = Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d');
    g.drawImage(own, 0, 0);
    const px = g.getImageData(0, 0, w, h).data;
    for (let i = 0; i < px.length; i += 4) [px[i], px[i + 2]] = [px[i + 2], px[i]]; // blue first, as from the emulator
    screen = openScreen(large, chosen, (using, why) => {
      large.style.imageRendering = using === 'pixels' ? 'pixelated' : 'auto';
      say.textContent = why ? `${named(chosen).name} does not work in this browser. This is ${named(using).name}.` : words(named(chosen));
    });
    fit(); screen.frame(new Uint8Array(px.buffer), w, h);
  }
  cell.querySelector('.upscalers').append(chooser({ items: looks.map((l) => [l.id, l.name, l.by]), value: chosen, label: 'Upscaler', change(id) { chosen = id; say.textContent = words(named(id)); screen?.set({ look: id }); } }));
  divider(stage, 'The line between the original and the upscaled picture', (v) => { split = v; place(); });
  for (const b of zooms) b.addEventListener('click', () => { zoom = +b.dataset.zoom; for (const o of zooms) o.setAttribute('aria-pressed', o === b); place(); fit(); });
  const go = (nx, ny) => { x = nx; y = ny; place(); }, point = (e) => { const r = whole.getBoundingClientRect(); go((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height); };
  whole.addEventListener('pointerdown', (e) => { if (e.button) return; whole.setPointerCapture(e.pointerId); point(e); });
  whole.addEventListener('pointermove', (e) => { if (whole.hasPointerCapture(e.pointerId)) point(e); });
  whole.addEventListener('keydown', (e) => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (d) { e.preventDefault(); go(x + d[0] * 0.05, y + d[1] * 0.07); }
  });
  new ResizeObserver(() => { place(); fit(); }).observe(stage);
  place();
  new IntersectionObserver(([e], io) => { if (e.isIntersecting) { io.disconnect(); open().catch((e) => console.warn('The upscalers did not load:', e)); } }, { rootMargin: '600px' }).observe(stage);
}

// ---------------------------------------------------------------- the dots
const ease = (t) => 1 - (1 - t) ** 3, clamp = (v) => Math.min(1, Math.max(0, v));
// What each display does when it is pointed at, on the same dots its word is made of. t is in
// seconds; `at(p)` says where a dot of the word is, `more(on)` lights further dots.
const ACTS = {
  // The controller's rumble: the word shakes, and the shaking runs out to both sides.
  GAMEPAD: { time: 1.5, at: (p, t) => [p.x + (t < 0.85 ? [0, 1, 0, -1][Math.floor(t * 22) % 4] : 0), p.y],
    more(on, t, w) {
      for (let k = 0; k < 3; k++) {
        const r = (t - k * 0.2) * 26, f = clamp(1.25 - t) * 0.5; // three waves
        if (r < 0) continue;
        for (let y = -3; y <= 9; y++) { const b = Math.round(r - Math.abs(y - 3) * 0.5); if (b > 0) { on(-2 - b, y, f); on(w + 1 + b, y, f); } }
      }
    } },
  // A moment kept: the word falls to pieces, and every dot goes back to where it was.
  SAVED: { time: 2.4, at: (p, t) => {
    const out = ease(clamp((t - p.x * 0.012) / 0.9)), back = clamp((t - 1.35) / 0.7), f = out * (1 - back * back * (3 - 2 * back));
    return [p.x + f * (5 + p.n * 16), p.y + f * (p.m - 0.4) * 13];
  } },
  // Files dropped in: one letter after the other falls onto the line and bounces once.
  '.JAR': { time: 1.9, at: (p, t) => {
    const u = clamp((t - p.l * 0.2) / 0.85), b = u < 0.55 ? 1 - (u / 0.55) ** 2 : 0.16 * Math.sin(((u - 0.55) / 0.45) * Math.PI);
    return [p.x, p.y - b * 18];
  } },
  // The network goes, ring by ring. The word stays.
  OFFLINE: { time: 2.2, at: (p) => [p.x, p.y],
    more(on, t, w, cols, rows, x0, y0) {
      const cx = w / 2, cy = 3, reach = 34 * (1 - clamp((t - 0.5) / 1.4));
      for (let y = -y0; y < rows - y0; y++) for (let x = -x0; x < cols - x0; x++) {
        const d = Math.hypot(x - cx, (y - cy) * 1.35);
        if (d > 8 && d < reach && Math.floor(d - t * 9) % 5 === 0) on(x, y, 0.42);
      }
    } },
};
class Dots {
  constructor(canvas) {
    this.c = canvas; this.g = canvas.getContext('2d'); this.word = canvas.dataset.word; this.w = this.word.length * 6 - 1;
    this.points = [];
    [...this.word].forEach((ch, l) => FONT[ch].forEach((row, y) => [...row].forEach((v, x) => v === '1' &&
      this.points.push({ x: l * 6 + x, y, l, red: ch === '.', n: Math.random(), m: Math.random() }))));
    this.act = null; this.since = 0; this.shown = reduced.matches; this.pointer = null; this.frame = 0;
    const cell = canvas.parentElement;
    cell.addEventListener('pointerenter', () => this.start(ACTS[this.word]));
    cell.addEventListener('pointerdown', () => this.start(ACTS[this.word]));
    canvas.addEventListener('pointermove', (e) => { const r = canvas.getBoundingClientRect(); this.pointer = [(e.clientX - r.left) / this.pitch, (e.clientY - r.top) / this.pitch]; this.wake(); });
    canvas.addEventListener('pointerleave', () => { this.pointer = null; this.wake(); });
    new ResizeObserver(() => this.size()).observe(canvas);
  }
  size() {
    const w = this.c.clientWidth, h = this.c.clientHeight, dpr = Math.min(3, devicePixelRatio || 1);
    if (!w) return;
    // The display's dots run to all four of the cell's lines; the word begins above the text.
    // Five greys, from just off the cell's own shade to its text.
    const css = getComputedStyle(this.c), read = (v) => parseInt(v.trim().slice(1, 3), 16), lo = read(css.getPropertyValue('--cell')), hi = read(css.getPropertyValue('--ink'));
    this.greys = [0.12, 0.3, 0.5, 0.74, 0.94].map((f) => { const a = Math.round(lo + (hi - lo) * f); return `rgb(${a} ${a} ${a})`; });
    this.pitch = w < 420 ? w / Math.max(46, this.w + 5) : w / Math.round(w / 10.2);
    this.cols = Math.round(w / this.pitch); this.rows = Math.ceil(h / this.pitch);
    this.x0 = Math.max(2, Math.round((w < 420 ? 20 : 28) / this.pitch)); this.y0 = Math.round((this.rows - 7) / 2);
    this.c.width = Math.round(w * dpr); this.c.height = Math.round(h * dpr); this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.level = new Float32Array(this.cols * this.rows); this.red = new Uint8Array(this.cols * this.rows); this.near = new Float32Array(this.cols * this.rows);
    this.draw(performance.now());
  }
  arrive() {
    // The word sets itself, column by column, falling a little.
    this.start({ time: 0.3 + this.w * 0.007, tick: 45, at: (p, t) => { const u = clamp((t - p.x * 0.007) / 0.26); return u <= 0 ? null : [p.x, p.y - (1 - ease(u)) * 9]; } }, true);
    this.shown = true;
  }
  start(act, force) {
    if (reduced.matches || !act || (!force && (this.act || !this.shown))) return;
    this.act = act; this.since = performance.now(); this.wake();
  }
  // The display moves in steps, like everything made of dots here.
  wake() { if (!this.frame) this.frame = setTimeout(() => { this.frame = 0; this.draw(performance.now()); }, this.act?.tick ?? TICK); }
  draw(now) {
    const { g, cols, rows, pitch, x0, y0, level, red, near } = this;
    if (!level) return;
    let more = false, t = (now - this.since) / 1000;
    if (this.act && t > this.act.time) this.act = null;
    level.fill(0); red.fill(0);
    const on = (x, y, v = 1, r) => { x = Math.round(x) + x0; y = Math.round(y) + y0; if (x < 0 || y < 0 || x >= cols || y >= rows) return; const i = y * cols + x; if (v > level[i]) { level[i] = v; red[i] = r ? 1 : 0; } };
    if (this.act) { more = true; this.act.more?.(on, Math.max(0, t), this.w, cols, rows, x0, y0); }
    if (this.shown) for (const p of this.points) { const q = this.act ? this.act.at(p, Math.max(0, t)) : [p.x, p.y]; if (q) on(q[0], q[1], 1, p.red); }
    g.clearRect(0, 0, this.c.clientWidth, this.c.clientHeight);
    const P = this.pointer;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const i = y * cols + x;
      // Dots light under the pointer in three strengths, and go out step by step behind it.
      let goal = 0;
      if (P) { const d = Math.hypot(x + 0.5 - P[0], y + 0.5 - P[1]); goal = d < 1.6 ? 0.66 : d < 3 ? 0.44 : d < 4.5 ? 0.22 : 0; }
      if (near[i] !== goal) { near[i] = goal > near[i] ? goal : Math.max(goal, near[i] - 0.11); if (near[i] !== goal) more = true; }
      const v = Math.max(level[i], near[i]), n = Math.ceil(v * 4 - 0.05), s = pitch * [0.2, 0.34, 0.5, 0.64, 0.8][n];
      g.fillStyle = red[i] ? '#be5c56' : this.greys[n];
      const px = (x + 0.5) * pitch - s / 2, py = (y + 0.5) * pitch - s / 2;
      g.fillRect(px, py, s, s);
    }
    if (more) this.wake();
  }
}
// The cells come one after the other in the order they are read, and in each the word, its title and
// its text. What is seen later, on a phone or by a slow scroll, comes when it is seen.
const CELL = 110, PART = 90;
function arrivals(all) {
  if (reduced.matches) return;
  const parts = new Map(); let last = -Infinity;
  const io = new IntersectionObserver((entries) => {
    const now = performance.now();
    for (const e of entries) if (e.isIntersecting) {
      const { cell, after, come } = parts.get(e.target); io.unobserve(e.target);
      cell.from ??= last = Math.max(now, last + CELL);
      setTimeout(come, Math.max(0, cell.from + after * PART - now));
    }
  }, { threshold: 0.5 });
  for (const d of all) {
    const cell = {}, add = (el, after, come) => { parts.set(el, { cell, after, come }); io.observe(el); };
    add(d.c, 0, () => d.arrive());
    // Words already on the screen stay there.
    if (d.c.getBoundingClientRect().top > innerHeight) d.c.parentElement.querySelectorAll('h3, p').forEach((el, i) => { el.style.opacity = 0; add(el, i + 1, () => dissolve(el, true, 280)); });
  }
}
export function start(board) {
  comparison(board.querySelector('.picture'));
  arrivals([...board.querySelectorAll('.dots')].map((c) => new Dots(c)));
}
