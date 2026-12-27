import { controllerBrand, inputName, isDualShock4 } from '../emulator/player/gamepads.ts';
import { $$ } from './dom.ts';
import { h } from './elements.ts';

const LETTERS_AND_SIGNS: Record<string, string> = {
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

const flipVertically = (glyph: string) => glyph.split(' ').reverse().join(' ');
const flipHorizontally = (glyph: string) =>
  glyph
    .split(' ')
    .map((row) => [...row].reverse().join(''))
    .join(' ');
const transpose = (glyph: string) => {
  const rows = glyph.split(' ');
  return rows.map((_, y) => rows.map((row) => row[y]).join('')).join(' ');
};

const UP = '...x... ..xxx.. .x.x.x. x..x..x ...x... ...x... ...x...';
const UP_LEFT = 'xxxxx.. xx..... x.x.... x..x... x...x.. .....x. ......x';
const ARROWS: Record<string, string> = {
  up: UP,
  down: flipVertically(UP),
  left: transpose(UP),
  right: flipHorizontally(transpose(UP)),
  'up-left': UP_LEFT,
  'up-right': flipHorizontally(UP_LEFT),
  'down-left': flipVertically(UP_LEFT),
  'down-right': flipHorizontally(flipVertically(UP_LEFT)),
};
const CROSS = Array.from({ length: 9 }, (_, y) => (y > 2 && y < 6 ? 'xxxxxxxxx' : '...xxx...')).join(' ');
const DISC = Array.from({ length: 13 }, (_, y) =>
  Array.from({ length: 13 }, (_, x) => (Math.hypot(x - 6, y - 6) <= 6.5 ? 'x' : '.')).join(''),
).join(' ');

const DIRECTION_OF_BUTTON: Record<string, string> = { b12: 'up', b13: 'down', b14: 'left', b15: 'right' };
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

let currentId: string | null = null;
let isStandardLayout = true;

export const glyphRows = (name: string): string[] | undefined => LETTERS_AND_SIGNS[name]?.split(' ');

function createGlyphPath(glyph: string, offset: number, className?: string) {
  const path = document.createElementNS(SVG_NAMESPACE, 'path');
  const runsOfRow = (row: string, y: number) =>
    [...row.matchAll(/x+/g)]
      .map(({ index, 0: run }) => `M${index + offset} ${y + offset}h${run.length}v1h-${run.length}z`)
      .join('');
  path.setAttribute('d', glyph.split(' ').map(runsOfRow).join(''));
  if (className) path.setAttribute('class', className);
  return path;
}

function createSvg(side: number, className: string, ...paths: SVGPathElement[]) {
  const svg = document.createElementNS(SVG_NAMESPACE, 'svg');
  svg.setAttribute('viewBox', `0 0 ${side} ${side}`);
  svg.setAttribute('class', className);
  svg.append(...paths);
  return svg;
}

export const controllerId = (): string | null => currentId;
export const hasStandardLayout = (): boolean => isStandardLayout;

export function setController(gamepad: Gamepad | null | undefined): boolean {
  const id = gamepad?.id ?? null;
  if (id === currentId) return false;
  currentId = id;
  isStandardLayout = !gamepad || gamepad.mapping === 'standard';
  document.documentElement.classList.toggle('has-pad', !!id);
  for (const el of $$('[data-pad]')) fillButtonHint(el);
  return true;
}

export const inputLabel = (input: string): string =>
  !isStandardLayout && /^b\d+$/.test(input) ? `Button ${+input.slice(1) + 1}` : inputName(input, currentId ?? '');

export function controllerName(): string {
  const id = currentId ?? '';
  if (isDualShock4(id)) return 'DualShock 4';
  if (/dualsense|0ce6/i.test(id)) return 'DualSense';
  const brand = controllerBrand(id);
  return brand === 'Controller' ? brand : `${brand} controller`;
}

export function createButtonMark(input: string): HTMLElement | SVGSVGElement {
  if (input === 'd') return createSvg(9, 'pm cross', createGlyphPath(CROSS, 0));
  if (input === 'l' || input === 'r') {
    const letter = LETTERS_AND_SIGNS[input.toUpperCase()] ?? '';
    return createSvg(13, 'pm stick', createGlyphPath(DISC, 0, 'face'), createGlyphPath(letter, 3));
  }
  const isButton = input[0] === 'b';
  const direction = DIRECTION_OF_BUTTON[input] ?? /^[lr]-(.+)$/.exec(input)?.[1];
  const arrow = direction && ARROWS[direction];
  if (arrow && (isStandardLayout || !isButton))
    return h(
      'i.pm.word-mark',
      null,
      isButton ? createSvg(9, 'pm-cross', createGlyphPath(CROSS, 0)) : input.charAt(0).toUpperCase(),
      createSvg(7, 'pm-way', createGlyphPath(arrow, 0)),
    );
  const label = inputLabel(input);
  const name = isStandardLayout ? label : label.replace('Button ', 'B');
  const sign = LETTERS_AND_SIGNS[name];
  return sign && isButton
    ? createSvg(13, 'pm', createGlyphPath(DISC, 0, 'face'), createGlyphPath(sign, 3))
    : h('i.pm.word-mark', null, name);
}

function fillButtonHint(el: HTMLElement) {
  const inputs = currentId && el.dataset.pad ? el.dataset.pad.split(' ') : [];
  el.replaceChildren(...inputs.map(createButtonMark));
}

export const createButtonHint = (inputs = ''): HTMLElement => {
  const el = h('i.pms', { 'aria-hidden': 'true', dataset: { pad: inputs } });
  fillButtonHint(el);
  return el;
};

export const setButtonHint = (el: HTMLElement, inputs: string): void => {
  el.dataset.pad = inputs;
  fillButtonHint(el);
};
