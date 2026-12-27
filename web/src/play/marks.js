// What is printed on a controller's buttons, drawn in squares, and where the page shows it: on the
// keys and words those buttons work (`hint`). Nothing of it is there without a controller, and a browser
// tells of one only after a button was pressed.
import { inputName, brand } from '../../js/pads.js';
import { $$, h } from './ui.js';

const SHAPES = {
  '✕': 'x.....x .x...x. ..x.x.. ...x... ..x.x.. .x...x. x.....x',
  '○': '..xxx.. .x...x. x.....x x.....x x.....x .x...x. ..xxx..',
  '□': 'xxxxxxx x.....x x.....x x.....x x.....x x.....x xxxxxxx',
  '△': '...x... ..x.x.. ..x.x.. .x...x. .x...x. x.....x xxxxxxx',
  A: '..xxx.. .xx.xx. .xx.xx. .xxxxx. .xx.xx. .xx.xx. .xx.xx.',
  B: '.xxxx.. .xx.xx. .xx.xx. .xxxx.. .xx.xx. .xx.xx. .xxxx..',
  X: '.xx.xx. .xx.xx. ..xxx.. ..xxx.. ..xxx.. .xx.xx. .xx.xx.',
  Y: '.xx.xx. .xx.xx. .xx.xx. ..xxx.. ...x... ...x... ...x...',
  L: '.xx.... .xx.... .xx.... .xx.... .xx.... .xx.... .xxxxx.',
  R: '.xxxx.. .xx.xx. .xx.xx. .xxxx.. .xx.xx. .xx.xx. .xx.xx.',
};
const ARROWS = {
  up: '...x... ..xxx.. .x.x.x. x..x..x ...x... ...x... ...x...',
  'up-left': 'xxxxx.. xx..... x.x.... x..x... x...x.. .....x. ......x',
};
const flip = (s) => s.split(' ').reverse().join(' ');
const mirror = (s) =>
  s
    .split(' ')
    .map((r) => [...r].reverse().join(''))
    .join(' ');
const turn = (s) => {
  const r = s.split(' ');
  return r.map((_, y) => r.map((q) => q[y]).join('')).join(' ');
};
Object.assign(ARROWS, {
  down: flip(ARROWS.up),
  left: turn(ARROWS.up),
  'up-right': mirror(ARROWS['up-left']),
  'down-left': flip(ARROWS['up-left']),
});
ARROWS.right = mirror(ARROWS.left);
ARROWS['down-right'] = mirror(ARROWS['down-left']);
const CROSS = Array.from({ length: 9 }, (_, y) => (y > 2 && y < 6 ? 'xxxxxxxxx' : '...xxx...')).join(' ');
const DISC = Array.from({ length: 13 }, (_, y) =>
  Array.from({ length: 13 }, (_, x) => (Math.hypot(x - 6, y - 6) <= 6.5 ? 'x' : '.')).join(''),
).join(' ');
/** The squares of a picture, as rows of `x`. */
export const shape = (name) => SHAPES[name]?.split(' ');

const NS = 'http://www.w3.org/2000/svg';
const path = (rows, by, cls) => {
  const p = document.createElementNS(NS, 'path');
  p.setAttribute(
    'd',
    rows
      .split(' ')
      .map((r, y) =>
        [...r.matchAll(/x+/g)].map((m) => `M${m.index + by} ${y + by}h${m[0].length}v1h-${m[0].length}z`).join(''),
      )
      .join(''),
  );
  if (cls) p.setAttribute('class', cls);
  return p;
};
const svg = (side, cls, ...paths) => {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', `0 0 ${side} ${side}`);
  s.setAttribute('class', cls);
  s.append(...paths);
  return s;
};

let id = null;
let usual = true;
export const padId = () => id;
/** Whether its buttons are where they are on most controllers; of another only the numbers are known. */
export const standard = () => usual;
/** What a button is called, in words. */
export const called = (input) =>
  !usual && /^b\d+$/.test(input) ? `Button ${+input.slice(1) + 1}` : inputName(input, id ?? '');
export function padName() {
  if (/dualshock|05c4|09cc/i.test(id)) return 'DualShock 4';
  if (/dualsense|0ce6/i.test(id)) return 'DualSense';
  return (
    { Xbox: 'Xbox controller', Nintendo: 'Nintendo controller', PlayStation: 'PlayStation controller' }[brand(id)] ??
    'Controller'
  );
}
/** One button as it looks: `b0`, `r-up`, `r-down-left`, or a whole piece: `d` the cross, `l` and `r` the sticks. */
export function mark(input) {
  if (input === 'd') return svg(9, 'pm cross', path(CROSS, 0));
  if (input === 'l' || input === 'r')
    return svg(13, 'pm stick', path(DISC, 0, 'face'), path(SHAPES[input.toUpperCase()], 3));
  const way = { b12: 'up', b13: 'down', b14: 'left', b15: 'right' }[input] ?? /^[lr]-(.+)$/.exec(input)?.[1];
  if (way && (usual || input[0] !== 'b'))
    return h(
      'i.pm.word-mark',
      null,
      input[0] === 'b' ? svg(9, 'pm-cross', path(CROSS, 0)) : input[0].toUpperCase(),
      svg(7, 'pm-way', path(ARROWS[way], 0)),
    );
  const name = usual ? inputName(input, id ?? '') : called(input).replace('Button ', 'B');
  return SHAPES[name] && input[0] === 'b'
    ? svg(13, 'pm', path(DISC, 0, 'face'), path(SHAPES[name], 3))
    : h('i.pm.word-mark', null, name);
}

const put = (el) => el.replaceChildren(...(id && el.dataset.pad ? el.dataset.pad.split(' ').map(mark) : []));
/** A place for the marks of `inputs`, empty while there is no controller. */
export const hint = (inputs = '') => {
  const el = h('i.pms', { 'aria-hidden': 'true', dataset: { pad: inputs } });
  put(el);
  return el;
};
/** Other buttons for a place there is. */
export const rehint = (el, inputs) => {
  el.dataset.pad = inputs;
  put(el);
};
/** The controller in use, or none; true when that is news. */
export function use(pad) {
  const now = pad?.id ?? null;
  if (now === id) return false;
  id = now;
  usual = !pad || pad.mapping === 'standard';
  document.documentElement.classList.toggle('has-pad', !!id);
  for (const el of $$('[data-pad]')) put(el);
  return true;
}
