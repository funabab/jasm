// The step after "Open file": JASM has tried the game out of sight and says which screen it was made
// for, with a picture of it, and the visitor can choose another. Of several files only those that do
// not say are asked about.
import { h } from '../../shared/elements.ts';
import { form } from '../interface/dialog.ts';
import { sizeList, shown } from '../interface/screen-size-choice.ts';
import { parseSize } from '../../emulator/discovery/phone-screen-sizes.ts';
import { checkScreenSize } from '../../emulator/discovery/screen-size-check.ts';
import type { ScreenSizeCheck } from '../../emulator/discovery/screen-size-check.ts';
import type { ScreenSizes } from '../../emulator/messages.ts';
import type { Bytes } from '../../shared/bytes.ts';
import type { Pair } from '../../emulator/player/rotation.ts';
import type { Brought } from '../emulator.ts';

const HANDS = 2;
const USUAL: Pair = [240, 320];
const px = (s: Pair) => s.join('x');
const likeliest = ({ sizes }: ScreenSizes) => px(sizes[0] ?? USUAL);
/** What was found out. When nothing can be, the usual size stands there and the visitor may change it: the file is added all the same. */
const known = (x: ScreenSizeCheck): Promise<ScreenSizes> =>
  x.sizes.catch((e: unknown): ScreenSizes => {
    console.warn(e);
    return { certainty: 'unsure', sizes: [USUAL] };
  });

/** Answers a Map from each game to its size as `240x320`, or null when the visitor called it off. */
export async function fit(games: Brought[]): Promise<Map<Brought, string> | null> {
  const [only] = games;
  if (!only) return new Map();
  if (games.length === 1) {
    const s = await one(only, checkScreenSize(only.jar, only.attrs));
    return s ? new Map([[only, s]]) : null;
  }
  const out = new Map<Brought, string>();
  const busy = new Set<ScreenSizeCheck>();
  const unsure: [Brought, ScreenSizes][] = [];
  const line = [...games];
  const word = h('p', { role: 'status' });
  const count = () => {
    word.textContent = `Finding the screen size of each: ${out.size} of ${games.length} done.`;
  };
  let off = false;
  count();
  const wait = form<true | null>({ title: `Trying ${games.length} games`, body: word, acts: [['Cancel', null]] });
  void wait.then(() => {
    off = true;
    for (const x of busy) x.close();
  });
  await Promise.all(
    Array.from({ length: HANDS }, async () => {
      for (let g: Brought | undefined; !off && (g = line.shift());) {
        const x = checkScreenSize(g.jar, g.attrs);
        busy.add(x);
        const r = await known(x);
        busy.delete(x);
        x.close();
        if (off) return;
        out.set(g, likeliest(r));
        count();
        if (r.certainty === 'unsure') unsure.push([g, r]);
      }
    }),
  );
  if (off) return null;
  wait.end(true);
  for (const [i, [g, r]] of unsure.entries()) {
    const s = await one(
      g,
      checkScreenSize(g.jar, g.attrs, r),
      unsure.length > 1 ? `${i + 1} of ${unsure.length}. ` : '',
      true,
    );
    if (s) out.set(g, s);
    else break; // the best guess for the rest
  }
  return out;
}

/** One game's step: its size, or null. */
async function one(g: Brought, x: ScreenSizeCheck, nth = '', many = false): Promise<string | null> {
  const word = h('p', { role: 'status' }, 'Finding its screen size…');
  const see = h('div.fit-see', { hidden: true });
  const body = h('div.fit', null, word, see);
  let size: string | null = null;
  let picks: [size: string, px: Bytes | null][] = [];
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
  void step.then(() => {
    gone = true;
    x.close();
  });
  void known(x).then(async ({ certainty: how, sizes }) => {
    const tried = how === 'unsure' ? sizes.slice(0, 3) : sizes.slice(0, 1);
    const all = tried.map(px);
    const best = likeliest({ certainty: how, sizes });
    size = best;
    const films = await x.captureStills(tried);
    if (gone) return;
    word.textContent =
      nth +
      (how === 'own'
        ? `This game draws at ${shown(best)}.`
        : how === 'any'
          ? `This game fits itself to the screen. Its pictures suit ${shown(best)}.`
          : films.some((f) => f.pixels) && all.length > 1
            ? 'The game does not say which screen it was made for. Pick the picture without gaps or cut edges.'
            : 'The game does not say which screen it was made for.');
    const list = sizeList({
      first: how === 'unsure' ? [] : [[best, `${shown(best)}, detected`]],
      value: best,
      label: 'Screen size',
      change: (s) => void other(s),
    });
    picks = films.map((f, i) => [all[i] ?? px(f.size), f.pixels]);
    draw();
    body.append(h('div.fit-size', null, h('span', null, 'Screen size'), list.el));
    step.ready();
    /** A size from the list: the game is shown at it as well. */
    async function other(s: string) {
      size = s;
      const t = ++turn;
      const sides = parseSize(s);
      if (sides && !picks.some(([k]) => k === s)) {
        see.classList.add('busy');
        const [f] = await x.captureStills([sides], films[0]?.at);
        if (gone || t !== turn) return;
        see.classList.remove('busy');
        const its = f?.pixels ?? null;
        picks = how === 'unsure' ? [...picks.slice(0, all.length), [s, its]] : [[s, its]];
      } else see.classList.remove('busy');
      if (how !== 'unsure') picks = picks.filter(([k]) => k === s);
      draw();
    }
    function draw() {
      const some = picks.flatMap(([s, p]) => (p ? [{ s, p, sides: parseSize(s) ?? USUAL }] : []));
      const tall = Math.max(1, ...some.map(({ sides }) => sides[1]));
      see.hidden = !some.length;
      see.replaceChildren(
        ...some.map(({ s, p, sides: [w, hi] }) => {
          const c = h('canvas', { width: w, height: hi });
          c.getContext('2d')?.putImageData(
            new ImageData(new Uint8ClampedArray(p.buffer, p.byteOffset, p.length), w, hi),
            0,
            0,
          );
          c.style.setProperty('--part', String(hi / tall));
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
                for (const b of see.children) b.setAttribute('aria-pressed', String(b.getAttribute('data-s') === s));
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
