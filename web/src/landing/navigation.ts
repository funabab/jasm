// The bar at the top is a small game. The runner from the logo follows a trail of dots through the
// names of the sections: it eats the dots while the reader reads, hops over the next name when that
// section begins, and at the page's end it leaps into the button, which goes red from where it
// went in. Scrolling back brings the runner out again, and the dots. The faster the page goes, the longer its trail.
// It moves only when the page does; at rest it blinks now and then. On phones there is one trail for the whole page.
import { reducedMotion } from '../shared/media-queries.ts';
import { $, $$ } from '../shared/dom.ts';
import { BODY_WIDTH, SQUARE_SIZE as SQUARE, BODY_HEIGHT as HIGH, RunnerTrail, drawRunner } from '../shared/runner.ts';
import type { RunnerPose } from '../shared/runner.ts';
const DOT = 2;
const TICK = 45;
const GAP = 5;
const STEP = 7; // sizes in dots of 2 px
const WIDE = (BODY_WIDTH * SQUARE) / DOT;
const TALL = (HIGH * SQUARE) / DOT;
const RISE = 10; // the runner's body; its trail is behind that
// The leap, in ticks: it crouches, flies, is in, and the red has filled the button.
const CROUCH = 2;
const IN = 10;
const FULL = 18;
const HIT = 3;
const GRAIN = 3; // HIT ticks the button stays down; a dot of the red is 3 px
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** From where to where, in dots. */
type Span = [from: number, to: number];

export function start(bar: HTMLElement): void {
  const row = $('.bar-in', bar);
  const mark = $('.mark', row);
  const name = $('.brand b', row);
  const links = [...row.querySelectorAll('nav a')].filter((a) => a instanceof HTMLAnchorElement);
  const open = $('.bar-open', row);
  const menu = $('.menu-open', row);
  const sections = links.map((a) => $(a.hash));
  const grounds = $$('main > section, .foot');
  const canvas = document.createElement('canvas');
  const g = canvas.getContext('2d');
  canvas.setAttribute('aria-hidden', 'true');
  row.append(canvas);
  let cols = 0;
  let rows = 0;
  let mid = 0;
  let words: Span[] = [];
  let trails: Span[] = [];
  let x = 0;
  let home = 0;
  let look = 0;
  let face = 0;
  let n = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lids = false;
  let placed = false;
  let current: number | undefined;
  let ground: HTMLElement | undefined;
  let leap = 0;
  let door: [x: number, y: number] = [0, 0];
  const trail = new RunnerTrail();
  const flood = document.createElement('canvas');
  const f = flood.getContext('2d');
  flood.className = 'wipe flood';
  flood.setAttribute('aria-hidden', 'true');
  $('span', open).before(flood);

  function fit() {
    const r = row.getBoundingClientRect();
    const box = (el: HTMLElement): Span => {
      const b = el.getBoundingClientRect();
      return [(b.left - r.left) / DOT, (b.right - r.left) / DOT];
    };
    cols = Math.ceil(r.width / DOT);
    rows = Math.ceil(r.height / DOT);
    mid = Math.round(rows / 2);
    if (canvas.width !== cols * DOT || canvas.height !== rows * DOT) {
      canvas.width = cols * DOT;
      canvas.height = rows * DOT;
      canvas.style.width = `${cols * DOT}px`;
      canvas.style.height = `${rows * DOT}px`;
    }
    home = box(mark)[1] - WIDE;
    const shown = links.filter((a) => a.offsetWidth);
    const stops = [name, ...shown, shown.length ? open : menu].map(box);
    words = stops.slice(0, -1);
    trails = words.map((w, i) => [Math.ceil(w[1] + GAP), Math.floor((stops[i + 1] ?? w)[0] - GAP)]);
    const b = open.getBoundingClientRect();
    door = [Math.round((b.left - r.left + b.width / 2) / DOT), Math.round((b.top - r.top) / DOT)];
    flood.width = Math.ceil(b.width / GRAIN);
    flood.height = Math.ceil(b.height / GRAIN);
    flood.style.width = `${flood.width * GRAIN}px`;
    flood.style.height = `${flood.height * GRAIN}px`;
    placed = false;
    wake();
  }
  /** The red in the button: a loose round front that runs out from where the runner went in. */
  function fill() {
    const w = flood.width;
    const h = flood.height;
    const p = leap - IN;
    const at = (p / (FULL - IN)) * (w / 2 + 9);
    f?.clearRect(0, 0, w, h);
    if (f && p >= 0 && leap < FULL) {
      f.fillStyle = '#b8544e';
      for (let j = 0; j < h; j++)
        for (let i = 0; i < w; i++)
          if ((at + 5 - Math.hypot(i + 0.5 - w / 2, j + 0.5 - h / 2)) / 8 > (BAYER[(j % 4) * 4 + (i % 4)]! + 0.5) / 16)
            f.fillRect(i, j, 1, 1);
    }
    open.classList.toggle('hit', leap >= IN && leap < IN + HIT);
    open.classList.toggle('turning', leap >= IN + 4);
  }
  /** Where the runner belongs for this place in the page. */
  function aim() {
    const y = scrollY;
    const end = document.documentElement.scrollHeight - innerHeight;
    if (y < 8) return home;
    const from =
      trails.length > 1 ? [0, ...sections.map((s) => s.getBoundingClientRect().top + y - innerHeight * 0.4)] : [0];
    let i = from.length - 1;
    while (i && y < (from[i] ?? 0)) i--;
    const begin = from[i] ?? 0;
    const to = from[i + 1] ?? end;
    const p = Math.min(1, Math.max(0, (y - begin) / Math.max(1, to - begin)));
    const way = trails[i];
    if (!way) return home;
    const [a, b] = way;
    return Math.round(a + 6 + p * Math.max(0, b - a - WIDE - 6)); // 6: room for its trail
  }
  function draw() {
    if (!g) return;
    g.setTransform(DOT, 0, 0, DOT, 0, 0);
    g.clearRect(0, 0, cols, rows);
    const c = leap ? cols : x + WIDE / 2;
    for (const [a, b] of trails) {
      const many = Math.max(0, Math.floor((b - a - 2) / STEP) + 1);
      const first = a + Math.floor((b - a - 2 - (many - 1) * STEP) / 2);
      for (let i = 0; i < many; i++) {
        const at = first + i * STEP;
        const eaten = at + 1 < c;
        g.fillStyle = eaten ? '#333333' : '#707070';
        g.fillRect(eaten ? at : at, mid - 1, eaten ? 1 : 2, eaten ? 1 : 2);
      }
    }
    if (leap > IN) {
      // it is in: a few drops fly up from the button's upper edge
      const t = leap - IN;
      g.fillStyle = '#be5c56';
      if (t < 6)
        for (const [i, v] of [
          [-13, 2.1],
          [-6, 2.9],
          [1, 2.4],
          [8, 3],
          [14, 2],
        ] as const) {
          const y = Math.round(door[1] - v * t + 0.42 * t * t);
          if (y < door[1]) g.fillRect(door[0] + i + Math.round((i * t) / 9), y, 2, 2);
        }
      return;
    }
    // Over a word it goes in a hop, by where it is, so a hop can stop, turn and go back. It stays up until its trail is past the word.
    let up = 0;
    const tail = 5 * trail.length;
    if (!leap)
      for (const [i, [l, r]] of words.entries()) {
        const d =
          Math.min(c - (l - 7 - (trail.isReversed && i ? tail : 0)), r + 7 + (trail.isReversed ? 0 : tail) - c) / 8;
        if (d > 0) up = Math.round(RISE * Math.sin((Math.min(1, d) * Math.PI) / 2));
      }
    let left = x;
    let top = mid - TALL / 2 - up - (!up && timer && trail.length > 1 && n % 4 > 1 ? 1 : 0);
    let pose: RunnerPose = {
      trailLength: trail.length,
      frame: n,
      eyeShift: look * (timer ? 2 / 3 : 1),
      eyesClosed: lids,
    };
    if (leap) {
      const t = Math.max(0, (leap - CROUCH) / (IN - CROUCH));
      left = x + t * (door[0] - WIDE / 2 - x);
      top = mid - TALL / 2 - 45 * t * (1 - t);
      pose = { trailLength: t ? 2 : 0.5, frame: leap, eyeShift: 2 / 3, crouch: t ? 0 : 1 };
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    drawRunner(g, Math.round(left * DOT), Math.round(top * DOT), SQUARE, pose, trail.isReversed);
  }
  function step() {
    timer = undefined;
    const end = trails.at(-1);
    if (!end) return;
    const goal = aim();
    const far = goal - x;
    const there = trails.length > 1 && goal >= end[1] - WIDE - 2;
    if (!placed || reducedMotion.matches) {
      x = goal;
      placed = true;
      look = face;
      leap = there ? FULL : 0;
      trail.advance(0, true);
      draw();
      done();
      return;
    }
    const was = x;
    if (there && !far ? leap < FULL : leap) {
      leap = there ? leap + 1 : Math.max(0, leap - 2);
      look = 1;
      timer = setTimeout(step, TICK);
    } else if (far && !leap) {
      x +=
        Math.sign(far) *
        Math.min(
          Math.abs(far),
          Math.max(1, Math.min(Math.round(Math.abs(far) * 0.3), Math.max(9, Math.round(Math.abs(far) * 0.16)))),
        );
      n++;
      look = Math.sign(far);
      timer = setTimeout(step, TICK);
    } else look = face;
    if (trail.advance((x - was) * DOT) && !timer) timer = setTimeout(step, TICK);
    draw();
    done();
  }
  function done() {
    const at = leap === FULL;
    fill();
    if (at !== open.classList.contains('reached')) {
      open.classList.toggle('reached', at);
      open.dispatchEvent(new Event('relit'));
    }
  }
  function wake() {
    if (!timer) timer = setTimeout(step, 0);
  }
  function locate() {
    let at = -1;
    sections.forEach((s, i) => {
      if (s.getBoundingClientRect().top < innerHeight * 0.4) at = i;
    });
    if (at !== current) {
      current = at;
      links.forEach((a, i) =>
        i === at ? a.setAttribute('aria-current', 'location') : a.removeAttribute('aria-current'),
      );
    }
    // The bar has the shade of the section under it.
    const under = grounds.findLast((s) => s.getBoundingClientRect().top <= bar.offsetHeight) ?? grounds[0];
    if (under && under !== ground) {
      ground = under;
      bar.style.setProperty('--under', getComputedStyle(under).backgroundColor);
    }
    wake();
  }
  // It looks at the name pointed at.
  [...links, open].forEach((a) => {
    a.addEventListener('pointerenter', (e) => {
      if (e.pointerType !== 'mouse') return;
      const r = a.getBoundingClientRect();
      const b = row.getBoundingClientRect();
      face = Math.sign((r.left + r.width / 2 - b.left) / DOT - x - WIDE / 2);
      wake();
    });
    a.addEventListener('pointerleave', () => {
      face = 0;
      wake();
    });
  });
  (function blink() {
    setTimeout(
      () => {
        if (!timer && !document.hidden && !reducedMotion.matches) {
          lids = true;
          draw();
          setTimeout(() => {
            lids = false;
            if (!timer) draw();
          }, 130);
        }
        blink();
      },
      3800 + Math.random() * 3600,
    );
  })();
  addEventListener('scroll', locate, { passive: true });
  new ResizeObserver(fit).observe(row);
  reducedMotion.addEventListener('change', wake);
  void document.fonts.ready.then(fit);
  fit();
  locate();
}
