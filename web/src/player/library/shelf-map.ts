// The bar at the top is the map of the shelf. The runner from the logo stands where the visitor is:
// after "Recent" and "Popular" there is a dot for every game, after "All games" one for every
// letter. It eats the dots on the way and hops over the names between, as on the landing page.
// A dot can be clicked or dragged along: under the pointer the last trail shows its letters.
import { $, $$ } from '../../shared/dom.ts';
import { h } from '../../shared/elements.ts';
import { reducedMotion } from '../../shared/media-queries.ts';
import { getContext2d } from '../../shared/canvas.ts';
import {
  BODY_WIDTH,
  SQUARE_SIZE as SQUARE,
  BODY_HEIGHT as HIGH,
  RunnerTrail,
  drawRunner,
} from '../../shared/runner.ts';
const DOT = 2;
const TICK = 45;
const WIDE = (BODY_WIDTH * SQUARE) / DOT;
const TALL = (HIGH * SQUARE) / DOT;
const RISE = 10;
const PAD = 12;

/** A dot of the map: the game it stands for, and its letter or name. */
export interface Mark {
  i: number;
  label?: string;
}
/** A part of the shelf, from the game `from` up to the one before `to`. */
export interface Section {
  name: string;
  from: number;
  to: number;
  marks: Mark[];
  /** Whether the marks are letters and not games. */
  letters: boolean;
}
/** The way through a section, with its name before it and the places of its dots. */
interface Path extends Section {
  el: HTMLElement;
  word: HTMLElement | false;
  at: number[];
  held: boolean;
}
export interface Trails {
  /** The sections in the order of the shelf, and the name of the filter they are left by. */
  set(sections: Section[], filtered?: string): void;
  /** The game in focus. */
  to(i: number): void;
}

/** `jump(i)` goes to the i-th game of the shelf, `home()` leaves a filter. */
export function trail(bar: HTMLElement, { jump, home }: { jump: (i: number) => void; home: () => void }): Trails {
  const row = $('.bar-in', bar);
  const nav = $('nav', row);
  const canvas = h('canvas', { 'aria-hidden': 'true' });
  const g = getContext2d(canvas);
  const tag = h('span.tag', { 'aria-hidden': 'true' });
  row.append(canvas, tag);
  let ways: Path[] = [];
  let words: [left: number, right: number][] = [];
  let index = 0;
  let cols = 0;
  let rows = 0;
  let mid = 0;
  let x: number | null = null;
  let look = 0;
  let n = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lids = false;
  let hover: { w: Path; k: number } | null = null;
  let narrow = false;
  let given: Section[] | null = null;
  let filter: string | undefined;
  const tail = new RunnerTrail();

  function set(sections: Section[], filtered?: string) {
    given = sections;
    filter = filtered;
    narrow = innerWidth < 800;
    // On a phone one trail stands for the whole shelf.
    const last = sections.at(-1);
    const list: Section[] =
      narrow && last && sections.length > 1
        ? [
            {
              name: '',
              from: 0,
              to: last.to,
              marks: sections.flatMap((s) => (s.letters ? s.marks : [{ i: s.from, label: s.name }])),
              letters: true,
            },
          ]
        : sections;
    ways = list.map((s) => {
      const el = h(
        'div.way',
        { className: 'way' + (s.letters ? ' long' : '') },
        s.letters && !narrow ? s.marks.map((m) => h('span', null, m.label)) : null,
      );
      el.style.setProperty('--n', String(s.marks.length));
      const word =
        !!s.name && h('button.word', { type: 'button', onclick: () => jump(s.from) }, h('span', null, s.name));
      const w: Path = { ...s, el, word, at: [], held: false };
      if (s.letters) {
        Object.assign(el, { tabIndex: 0 });
        el.setAttribute('role', 'slider');
        el.setAttribute('aria-label', 'Letter');
        el.setAttribute('aria-valuemin', '0');
        el.setAttribute('aria-valuemax', String(s.marks.length - 1));
        el.onkeydown = (e) => {
          const k = markOf(w, index);
          const goes: Record<string, number> = {
            ArrowLeft: k - 1,
            ArrowDown: k - 1,
            ArrowRight: k + 1,
            ArrowUp: k + 1,
            Home: 0,
            End: s.marks.length - 1,
          };
          const next = goes[e.key];
          if (next === undefined) return;
          e.preventDefault();
          e.stopPropagation();
          const m = s.marks[Math.max(0, Math.min(s.marks.length - 1, next))];
          if (m) jump(m.i);
        };
      } else el.setAttribute('aria-hidden', 'true');
      el.onpointerdown = (e) => {
        if (e.button) return;
        e.preventDefault();
        el.setPointerCapture(e.pointerId);
        w.held = true;
        point(w, e, true);
      };
      el.onpointermove = (e) => point(w, e, w.held);
      el.onpointerup = el.onpointercancel = (e) => {
        w.held = false;
        if (e.pointerType !== 'mouse') rest();
      };
      el.onpointerleave = () => {
        if (!w.held) rest();
      };
      return w;
    });
    nav.replaceChildren(
      ...(filter
        ? [
            h(
              'button.word.filter',
              { type: 'button', 'aria-label': `Leave ${filter}, show all games`, onclick: home },
              h('span', null, filter),
              h('i', { 'aria-hidden': 'true' }),
            ),
          ]
        : []),
      ...ways.flatMap((w) => (filter || !w.word ? [w.el] : [w.word, w.el])),
    );
    x = null;
    fit();
  }
  function fit() {
    const r = row.getBoundingClientRect();
    cols = Math.ceil(r.width / DOT);
    rows = Math.ceil(r.height / DOT);
    mid = Math.round(rows / 2);
    if (canvas.width !== cols * DOT || canvas.height !== rows * DOT) {
      canvas.width = cols * DOT;
      canvas.height = rows * DOT;
      canvas.style.width = `${cols * DOT}px`;
      canvas.style.height = `${rows * DOT}px`;
    }
    for (const w of ways) {
      const b = w.el.getBoundingClientRect();
      const a = (b.left - r.left) / DOT + PAD;
      const z = (b.right - r.left) / DOT - PAD;
      const many = w.marks.length;
      w.at = w.marks.map((_, k) => Math.round(many > 1 ? a + ((z - a) * k) / (many - 1) : (a + z) / 2));
      $$('span', w.el).forEach((s, k) => {
        s.style.left = `${(w.at[k] ?? 0) * DOT - (b.left - r.left)}px`;
      });
    }
    words = $$('.word', nav).map((el) => {
      const b = el.getBoundingClientRect();
      return [(b.left - r.left) / DOT, (b.right - r.left) / DOT];
    });
    wake();
  }
  const markOf = (w: Path, i: number) => {
    let k = 0;
    w.marks.forEach((m, j) => {
      if (m.i <= i) k = j;
    });
    return k;
  };
  const wayOf = (i: number) => ways.find((w) => i >= w.from && i < w.to) ?? ways[0];
  /** Where the runner's middle belongs for the game in focus: on its dot, or between two letters. */
  function aim() {
    const w = wayOf(index);
    if (!w) return 0;
    const k = markOf(w, index);
    const mark = w.marks[k];
    const here = w.at[k];
    if (!mark || here === undefined) return 0;
    const next = w.at[k + 1];
    const end = w.marks[k + 1]?.i ?? w.to;
    return next === undefined ? here : here + (next - here) * Math.min(1, (index - mark.i) / Math.max(1, end - mark.i));
  }
  function near(w: Path, e: PointerEvent) {
    const r = row.getBoundingClientRect();
    const px = (e.clientX - r.left) / DOT;
    let best = 0;
    let least = Infinity;
    w.at.forEach((v, k) => {
      const d = Math.abs(v - px);
      if (d < least) [best, least] = [k, d];
    });
    return best;
  }
  function point(w: Path, e: PointerEvent, go: boolean) {
    const k = near(w, e);
    const m = w.marks[k];
    hover = { w, k };
    w.el.querySelectorAll('span').forEach((s, j) => s.classList.toggle('on', j === k));
    if (go && m && markOf(w, index) !== k) jump(m.i);
    wake();
  }
  function rest() {
    hover = null;
    for (const s of nav.querySelectorAll('.way span.on')) s.classList.remove('on');
    wake();
  }
  function draw() {
    g.setTransform(DOT, 0, 0, DOT, 0, 0);
    g.clearRect(0, 0, cols, rows);
    const c = x ?? 0;
    for (const w of ways) {
      const lettered = w.letters && !narrow && w.el.matches(':hover, :focus-visible');
      const [first = 0, second = Infinity] = w.at;
      if (!lettered)
        w.at.forEach((v, k) => {
          const eaten = v < c - 1;
          const on = hover?.w === w && hover.k === k;
          g.fillStyle = on ? '#e6e6e6' : eaten ? '#404040' : '#7a7a7a';
          const s = on ? 4 : second - first < 4 ? 1 : 2;
          g.fillRect(v - (s >> 1), mid - (s >> 1), s, s);
        });
    }
    // Over a name it goes in a hop, by where it is, so a hop can stop, turn and go back. It stays up until its trail is past the word.
    let up = 0;
    const behind = 5 * tail.length;
    for (const [l, r] of words) {
      const d = Math.min(c - (l - 7 - (tail.isReversed ? behind : 0)), r + 7 + (tail.isReversed ? 0 : behind) - c) / 8;
      if (d > 0) up = Math.max(up, Math.round(RISE * Math.sin((Math.min(1, d) * Math.PI) / 2)));
    }
    const hop = !up && timer && tail.length > 1 && n % 4 > 1 ? 1 : 0;
    g.setTransform(1, 0, 0, 1, 0, 0);
    drawRunner(
      g,
      Math.round((c - WIDE / 2) * DOT),
      Math.round((mid - TALL / 2 - up - hop) * DOT),
      SQUARE,
      { trailLength: tail.length, frame: n, eyeShift: (look * 2) / 3, eyesClosed: lids },
      tail.isReversed,
    );
    // The letter it stands on, or what the pointer is on.
    const w = hover?.w ?? wayOf(index);
    if (!w) return;
    const k = hover ? hover.k : markOf(w, index);
    const text =
      hover && w.letters && !narrow && (w !== wayOf(index) || k !== markOf(w, index))
        ? ''
        : hover || w.letters
          ? w.marks[k]?.label
          : '';
    tag.textContent = text ?? '';
    tag.classList.toggle('lit', !!hover);
    const at = (hover ? (w.at[k] ?? c) : c) * DOT;
    const half = tag.offsetWidth / 2;
    tag.style.transform = `translateX(${Math.round(Math.max(0, Math.min(row.clientWidth - 2 * half, at - half)))}px)`;
  }
  function step() {
    timer = undefined;
    if (!ways.length) return;
    const goal = aim();
    const far = goal - (x ?? goal);
    const was = x ?? goal;
    if (x === null || reducedMotion.matches) {
      x = goal;
      look = 0;
    } else if (Math.abs(far) >= 1) {
      x +=
        Math.sign(far) *
        Math.min(Math.abs(far), Math.max(1, Math.min(Math.abs(far) * 0.3, Math.max(9, Math.abs(far) * 0.16))));
      n++;
      look = Math.sign(far);
      timer = setTimeout(step, TICK);
    } else {
      x = goal;
      look = 0;
    }
    if (tail.advance((x - was) * DOT, reducedMotion.matches) && !timer) timer = setTimeout(step, TICK);
    draw();
  }
  const wake = () => {
    if (!timer) timer = setTimeout(step, 0);
  };
  function to(i: number) {
    index = i;
    const w = wayOf(i);
    const k = w ? markOf(w, i) : 0;
    for (const v of ways) {
      v.word && v.word.toggleAttribute('aria-current', v === w);
      if (v.letters) {
        const m = markOf(v, i);
        v.el.setAttribute('aria-valuenow', String(m));
        v.el.setAttribute('aria-valuetext', v.marks[v === w ? k : 0]?.label ?? '');
      }
    }
    wake();
  }
  (function blink() {
    setTimeout(
      () => {
        if (!timer && !document.hidden && !reducedMotion.matches && ways.length) {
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
  new ResizeObserver(() => {
    if (given && narrow !== innerWidth < 800) set(given, filter);
    else fit();
  }).observe(row);
  void document.fonts.ready.then(fit);
  return { set, to };
}
