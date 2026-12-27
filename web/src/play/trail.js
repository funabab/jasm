// The bar at the top is the map of the shelf. The runner from the logo stands where the visitor is:
// after "Recent" and "Popular" there is a dot for every game, after "All games" one for every
// letter. It eats the dots on the way and hops over the names between, as on the landing page.
// A dot can be clicked or dragged along: under the pointer the last trail shows its letters.
import { h, reduced } from './ui.js';
import { BODY, DOT as SQUARE, TALL as HIGH, Trail, paint } from '../runner.js';
const DOT = 2;
const TICK = 45;
const WIDE = (BODY * SQUARE) / DOT;
const TALL = (HIGH * SQUARE) / DOT;
const RISE = 10;
const PAD = 12;

/** `jump(i)` goes to the i-th game of the shelf, `home()` leaves a filter. */
export function trail(bar, { jump, home }) {
  const row = bar.querySelector('.bar-in');
  const nav = row.querySelector('nav');
  const canvas = h('canvas', { 'aria-hidden': 'true' });
  const g = canvas.getContext('2d');
  const tag = h('span.tag', { 'aria-hidden': 'true' });
  row.append(canvas, tag);
  let ways = [];
  let words = [];
  let index = 0;
  let cols = 0;
  let rows = 0;
  let mid = 0;
  let x = null;
  let look = 0;
  let n = 0;
  let timer = 0;
  let lids = 0;
  let hover = null;
  let narrow = false;
  let given = null;
  let filter = null;
  const tail = new Trail();

  /** `sections` are `{ name, from, to, marks: [{ i, label }] }` in the order of the shelf. */
  function set(sections, filtered) {
    given = sections;
    filter = filtered;
    narrow = innerWidth < 800;
    // On a phone one trail stands for the whole shelf.
    const list =
      narrow && sections.length > 1
        ? [
            {
              name: '',
              from: 0,
              to: sections.at(-1).to,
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
      el.style.setProperty('--n', s.marks.length);
      const word =
        !!s.name && h('button.word', { type: 'button', onclick: () => jump(s.from) }, h('span', null, s.name));
      const w = { ...s, el, word, at: [] };
      if (s.letters) {
        Object.assign(el, { tabIndex: 0 });
        el.setAttribute('role', 'slider');
        el.setAttribute('aria-label', 'Letter');
        el.setAttribute('aria-valuemin', 0);
        el.setAttribute('aria-valuemax', s.marks.length - 1);
        el.onkeydown = (e) => {
          const k = markOf(w, index);
          const next = {
            ArrowLeft: k - 1,
            ArrowDown: k - 1,
            ArrowRight: k + 1,
            ArrowUp: k + 1,
            Home: 0,
            End: s.marks.length - 1,
          }[e.key];
          if (next == null) return;
          e.preventDefault();
          e.stopPropagation();
          jump(s.marks[Math.max(0, Math.min(s.marks.length - 1, next))].i);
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
      ...ways.flatMap((w) => [filter ? null : w.word, w.el].filter(Boolean)),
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
      const spans = w.el.querySelectorAll('span');
      spans.forEach((s, k) => {
        s.style.left = `${w.at[k] * DOT - (b.left - r.left)}px`;
      });
    }
    words = [...nav.querySelectorAll('.word')].map((el) => {
      const b = el.getBoundingClientRect();
      return [(b.left - r.left) / DOT, (b.right - r.left) / DOT];
    });
    wake();
  }
  const markOf = (w, i) => {
    let k = 0;
    w.marks.forEach((m, j) => {
      if (m.i <= i) k = j;
    });
    return k;
  };
  const wayOf = (i) => ways.find((w) => i >= w.from && i < w.to) ?? ways[0];
  /** Where the runner's middle belongs for the game in focus: on its dot, or between two letters. */
  function aim() {
    const w = wayOf(index);
    if (!w?.at.length) return 0;
    const k = markOf(w, index);
    const from = w.marks[k].i;
    const end = w.marks[k + 1]?.i ?? w.to;
    return k + 1 < w.at.length
      ? w.at[k] + (w.at[k + 1] - w.at[k]) * Math.min(1, (index - from) / Math.max(1, end - from))
      : w.at[k];
  }
  function near(w, e) {
    const r = row.getBoundingClientRect();
    const px = (e.clientX - r.left) / DOT;
    let best = 0;
    w.at.forEach((v, k) => {
      if (Math.abs(v - px) < Math.abs(w.at[best] - px)) best = k;
    });
    return best;
  }
  function point(w, e, go) {
    const k = near(w, e);
    const m = w.marks[k];
    hover = { w, k };
    w.el.querySelectorAll('span').forEach((s, j) => s.classList.toggle('on', j === k));
    if (go && markOf(w, index) !== k) jump(m.i);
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
    const c = x;
    for (const w of ways) {
      const lettered = w.letters && !narrow && w.el.matches(':hover, :focus-visible');
      if (!lettered)
        w.at.forEach((v, k) => {
          const eaten = v < c - 1;
          const on = hover?.w === w && hover.k === k;
          g.fillStyle = on ? '#e6e6e6' : eaten ? '#404040' : '#7a7a7a';
          const s = on ? 4 : w.at[1] - w.at[0] < 4 ? 1 : 2;
          g.fillRect(v - (s >> 1), mid - (s >> 1), s, s);
        });
    }
    // Over a name it goes in a hop, by where it is, so a hop can stop, turn and go back. It stays up until its trail is past the word.
    let up = 0;
    const behind = 5 * tail.long;
    for (const [l, r] of words) {
      const d = Math.min(c - (l - 7 - (tail.back ? behind : 0)), r + 7 + (tail.back ? 0 : behind) - c) / 8;
      if (d > 0) up = Math.max(up, Math.round(RISE * Math.sin((Math.min(1, d) * Math.PI) / 2)));
    }
    const hop = !up && timer && tail.long > 1 && n % 4 > 1 ? 1 : 0;
    g.setTransform(1, 0, 0, 1, 0, 0);
    paint(
      g,
      Math.round((c - WIDE / 2) * DOT),
      Math.round((mid - TALL / 2 - up - hop) * DOT),
      SQUARE,
      { trail: tail.long, n, eye: (look * 2) / 3, lids },
      tail.back,
    );
    // The letter it stands on, or what the pointer is on.
    const w = hover?.w ?? wayOf(index);
    const k = hover ? hover.k : markOf(w, index);
    const text =
      hover && w.letters && !narrow && (w !== wayOf(index) || k !== markOf(w, index))
        ? ''
        : hover || w.letters
          ? w.marks[k]?.label
          : '';
    tag.textContent = text ?? '';
    tag.classList.toggle('lit', !!hover);
    const at = (hover ? w.at[k] : c) * DOT;
    const half = tag.offsetWidth / 2;
    tag.style.transform = `translateX(${Math.round(Math.max(0, Math.min(row.clientWidth - 2 * half, at - half)))}px)`;
  }
  function step() {
    timer = 0;
    if (!ways.length) return;
    const goal = aim();
    const far = goal - (x ?? goal);
    const was = x ?? goal;
    if (x === null || reduced.matches) {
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
    if (tail.tick((x - was) * DOT, reduced.matches) && !timer) timer = setTimeout(step, TICK);
    draw();
  }
  const wake = () => {
    if (!timer) timer = setTimeout(step, 0);
  };
  function to(i) {
    index = i;
    const w = wayOf(i);
    const k = markOf(w, i);
    for (const v of ways) {
      v.word && v.word.toggleAttribute('aria-current', v === w);
      if (v.letters) {
        const m = markOf(v, i);
        v.el.setAttribute('aria-valuenow', m);
        v.el.setAttribute('aria-valuetext', v === w ? v.marks[k]?.label : (v.marks[0]?.label ?? ''));
      }
    }
    wake();
  }
  (function blink() {
    setTimeout(
      () => {
        if (!timer && !document.hidden && !reduced.matches && ways.length) {
          lids = 1;
          draw();
          setTimeout(() => {
            lids = 0;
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
  document.fonts.ready.then(fit);
  return { set, to };
}
