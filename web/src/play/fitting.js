// The step after "Open file": JASM has tried the game out of sight and says which screen it was made
// for, with a picture of it, and the visitor can choose another. Of several files only those that do
// not say are asked about.
import { h } from './ui.js';
import { form } from './ask.js';
import { sizeList, shown } from './sizes.js';
import { examine } from '../../js/sizing.js';

const HANDS = 2;
const px = (s) => s.join('x');
/** What was found out. When nothing can be, the usual size stands there and the visitor may change it: the file is added all the same. */
const known = (x) =>
  x.size.catch((e) => {
    console.warn(e);
    return { how: 'unsure', sizes: [[240, 320]] };
  });

/** Answers a Map from each game to its size as `240x320`, or null when the visitor called it off. `games`: [{ title, jar, attrs }] */
export async function fit(games) {
  if (!games.length) return new Map();
  if (games.length === 1) {
    const s = await one(games[0], examine(games[0].jar, games[0].attrs));
    return s && new Map([[games[0], s]]);
  }
  const out = new Map();
  const busy = new Set();
  const unsure = [];
  const line = [...games];
  const word = h('p', { role: 'status' });
  const count = () => {
    word.textContent = `Finding the screen size of each: ${out.size} of ${games.length} done.`;
  };
  let off = false;
  count();
  const wait = form({ title: `Trying ${games.length} games`, body: word, acts: [['Cancel', null]] });
  wait.then(() => {
    off = true;
    for (const x of busy) x.end();
  });
  await Promise.all(
    Array.from({ length: HANDS }, async () => {
      for (let g; !off && (g = line.shift());) {
        const x = examine(g.jar, g.attrs);
        busy.add(x);
        const r = await known(x);
        busy.delete(x);
        x.end();
        if (off) return;
        out.set(g, px(r.sizes[0]));
        count();
        if (r.how === 'unsure') unsure.push([g, r]);
      }
    }),
  );
  if (off) return null;
  wait.end(true);
  for (let i = 0; i < unsure.length; i++) {
    const [g, r] = unsure[i];
    const s = await one(g, examine(g.jar, g.attrs, r), unsure.length > 1 ? `${i + 1} of ${unsure.length}. ` : '', true);
    if (s) out.set(g, s);
    else break; // the best guess for the rest
  }
  return out;
}

/** One game's step: its size, or null. */
async function one(g, x, nth = '', many) {
  const word = h('p', { role: 'status' }, 'Finding its screen size…');
  const see = h('div.fit-see', { hidden: true });
  const body = h('div.fit', null, word, see);
  let size = null;
  let picks = [];
  let gone = false;
  let turn = 0;
  const step = form({
    title: g.title,
    body,
    acts: [
      [many ? 'Skip' : 'Cancel', null],
      [many ? 'Use this size' : 'Add game', () => size, 'lit'],
    ],
    wait: true,
  });
  step.then(() => {
    gone = true;
    x.end();
  });
  known(x).then(async ({ how, sizes }) => {
    const all = (how === 'unsure' ? sizes.slice(0, 3) : sizes.slice(0, 1)).map(px);
    size = all[0];
    const films = await x.shots(all.map((s) => s.split('x').map(Number)));
    if (gone) return;
    word.textContent =
      nth +
      (how === 'own'
        ? `This game draws at ${shown(size)}.`
        : how === 'any'
          ? `This game fits itself to the screen. Its pictures suit ${shown(size)}.`
          : films.some((f) => f.px) && all.length > 1
            ? 'The game does not say which screen it was made for. Pick the picture without gaps or cut edges.'
            : 'The game does not say which screen it was made for.');
    const list = sizeList({
      first: how === 'unsure' ? [] : [[size, `${shown(size)}, detected`]],
      value: size,
      label: 'Screen size',
      change: other,
    });
    picks = films.map(({ px: p }, i) => [all[i], p]);
    draw();
    body.append(h('div.fit-size', null, h('span', null, 'Screen size'), list.el));
    step.ready();
    /** A size from the list: the game is shown at it as well. */
    async function other(s) {
      size = s;
      const t = ++turn;
      if (!picks.some(([k]) => k === s)) {
        see.classList.add('busy');
        const [f] = await x.shots([s.split('x').map(Number)], films[0].at);
        if (gone || t !== turn) return;
        see.classList.remove('busy');
        picks = how === 'unsure' ? [...picks.slice(0, all.length), [s, f.px]] : [[s, f.px]];
      } else see.classList.remove('busy');
      if (how !== 'unsure') picks = picks.filter(([k]) => k === s);
      draw();
    }
    function draw() {
      const some = picks.filter(([, p]) => p);
      const tall = Math.max(1, ...some.map(([s]) => +s.split('x')[1]));
      see.hidden = !some.length;
      see.replaceChildren(
        ...some.map(([s, p]) => {
          const [w, hi] = s.split('x').map(Number);
          const c = h('canvas', { width: w, height: hi });
          c.getContext('2d').putImageData(
            new ImageData(new Uint8ClampedArray(p.buffer, p.byteOffset, p.length), w, hi),
            0,
            0,
          );
          c.style.setProperty('--part', hi / tall);
          c.style.aspectRatio = `${w} / ${hi}`;
          if (picks.length === 1) {
            c.setAttribute('role', 'img');
            c.setAttribute('aria-label', `The game at ${shown(s)}`);
            return c;
          }
          return h(
            'button.fit-pick',
            {
              type: 'button',
              'aria-pressed': String(s === size),
              onclick: () => {
                size = s;
                turn++;
                see.classList.remove('busy');
                list.value = s;
                for (const b of see.children) b.setAttribute('aria-pressed', String(b.dataset.s === s));
              },
              'data-s': s,
            },
            c,
            h('span', null, shown(s)),
          );
        }),
      );
    }
  });
  return step;
}
