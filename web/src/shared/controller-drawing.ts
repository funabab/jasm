import { controllerBrand, inputName } from '../emulator/player/gamepads.ts';
import type { Pair } from '../emulator/player/rotation.ts';
import { bayerThreshold } from './bayer.ts';
import { glyphRows } from './button-marks.ts';
import { getContext2d } from './canvas.ts';
import { h } from './elements.ts';

export interface ControllerDrawing {
  el: HTMLCanvasElement;
  showPressed(inputs: Iterable<string>): void;
  showFocused(inputs: string[]): void;
}
type PaintSquare = (x: number, y: number) => void;
type PaintDiscSquare = (x: number, y: number, distanceFromCentre: number) => void;
type Button = [input: string, x: number, y: number];
type Arm = [input: string, x: number, y: number, width: number, height: number];
interface Shoulder {
  input: string;
  isRight: boolean;
  centreY: number;
  halfHeight: number;
  halfWidth: number;
}

const COLUMNS = 113;
const ROWS = 73;
const MIDDLE = 56;
const SQUARE_PX = 3;

const BODY_GREYS = ['#1f1f1f', '#2f2f2f', '#3d3d3d', '#4c4c4c', '#5e5e5e'];
const HOLE = '#1b1b1b';
const STICK_WELL = '#141414';
const LIT_RIM = '#5e5e5e';
const SHADED_RIM = '#262626';
const CROSS_NOTCH = '#6c6c6c';
const SIGN = '#c8c8c8';
const PRESSED_SIGN = '#ffffff';
const PRESSED = '#be5c56';
const PRESSED_DARK = '#5e2c29';
const FOCUS_RING = '#e6e6e6';

const TRIGGER_HALF_HEIGHT = 5;
const SHOULDERS: Shoulder[] = [
  { input: 'b6', isRight: false, centreY: 5, halfHeight: TRIGGER_HALF_HEIGHT, halfWidth: 8.5 },
  { input: 'b4', isRight: false, centreY: 11.5, halfHeight: 3, halfWidth: 11 },
  { input: 'b7', isRight: true, centreY: 5, halfHeight: TRIGGER_HALF_HEIGHT, halfWidth: 8.5 },
  { input: 'b5', isRight: true, centreY: 11.5, halfHeight: 3, halfWidth: 11 },
];
const FACE_BUTTON_OFFSETS: Button[] = [
  ['b3', 0, -9],
  ['b1', 9, 0],
  ['b0', 0, 9],
  ['b2', -9, 0],
];
const CROSS_ARMS: Arm[] = [
  ['b12', -2, -9, 5, 7],
  ['b13', -2, 3, 5, 7],
  ['b14', -9, -2, 7, 5],
  ['b15', 3, -2, 7, 5],
];
const CROSS_NOTCHES: Pair[] = [
  [0, -7],
  [0, 7],
  [-7, 0],
  [7, 0],
];

const { hypot, abs, min, max, floor, ceil } = Math;

const distanceToRoundedBox = (
  x: number,
  y: number,
  centreX: number,
  centreY: number,
  halfWidth: number,
  halfHeight: number,
  radius: number,
) => {
  const dx = abs(x - centreX) - halfWidth + radius;
  const dy = abs(y - centreY) - halfHeight + radius;
  return hypot(max(dx, 0), max(dy, 0)) + min(max(dx, dy), 0) - radius;
};

const distanceToTaperedGrip = (
  x: number,
  y: number,
  [startX, startY]: Pair,
  [endX, endY]: Pair,
  startRadius: number,
  endRadius: number,
) => {
  const dx = endX - startX;
  const dy = endY - startY;
  const along = max(0, min(1, ((x - startX) * dx + (y - startY) * dy) / (dx ** 2 + dy ** 2)));
  return hypot(x - startX - along * dx, y - startY - along * dy) - startRadius - along * (endRadius - startRadius);
};

const smoothUnion = (a: number, b: number, blend: number) => {
  const overlap = max(blend - abs(a - b), 0) / blend;
  return min(a, b) - (overlap * overlap * blend) / 4;
};

const distanceToBody = (x: number, y: number) => {
  const mirroredX = MIDDLE - abs(x - MIDDLE);
  const plate = distanceToRoundedBox(x, y, MIDDLE, 29, 36, 15, 7);
  const lobe = hypot(mirroredX - 23, y - 28) - 16.5;
  const grip = distanceToTaperedGrip(mirroredX, y, [20, 32], [11.5, 60], 14, 8.5);
  return smoothUnion(smoothUnion(plate, lobe, 4), grip, 5);
};

export function createControllerDrawing(gamepadId: string | null): ControllerDrawing {
  const id = gamepadId ?? '';
  const brand = controllerBrand(id);
  const hasTouchpad = brand === 'PlayStation';
  const hasLowLeftStick = hasTouchpad || brand === 'Controller';
  const [crossX, crossY]: Pair = hasLowLeftStick ? [23, 28] : [40, 43];
  const [leftStickX, leftStickY]: Pair = hasLowLeftStick ? [40, 43] : [23, 28];
  const faceButtons = FACE_BUTTON_OFFSETS.map(([input, x, y]): Button => [input, 89 + x, 28 + y]);
  const menuButtons: Button[] = hasTouchpad
    ? [
        ['b8', 34, 17],
        ['b9', 78, 17],
      ]
    : [
        ['b8', 46, 27],
        ['b9', 66, 27],
      ];

  const el = h('canvas.pad-drawing', {
    width: COLUMNS * SQUARE_PX,
    height: ROWS * SQUARE_PX,
    'aria-hidden': 'true',
  });
  const context = getContext2d(el);
  context.scale(SQUARE_PX, SQUARE_PX);
  let pressed = new Set<string>();
  let focused: string[] = [];

  const paint = (x: number, y: number, colour: string) => {
    context.fillStyle = colour;
    context.fillRect(x, y, 1, 1);
  };
  const paintGrey = (x: number, y: number, brightness: number) => {
    const level = max(0, min(3.99, brightness));
    const step = floor(level);
    paint(x, y, BODY_GREYS[level - step > bayerThreshold(x, y) ? step + 1 : step]!);
  };
  const paintPressed = (x: number, y: number) => paint(x, y, (x + y) & 1 ? PRESSED_DARK : PRESSED);
  const paintHole = (input: string, x: number, y: number) =>
    pressed.has(input) ? paintPressed(x, y) : paint(x, y, HOLE);

  const forDisc = (centreX: number, centreY: number, radius: number, paintSquare: PaintDiscSquare) => {
    for (let y = ceil(centreY - radius); y <= centreY + radius; y++)
      for (let x = ceil(centreX - radius); x <= centreX + radius; x++) {
        const distance = hypot(x - centreX, y - centreY);
        if (distance <= radius) paintSquare(x, y, distance / radius);
      }
  };
  const forBox = (left: number, top: number, width: number, height: number, paintSquare: PaintSquare) => {
    for (let y = top; y < top + height; y++) for (let x = left; x < left + width; x++) paintSquare(x, y);
  };
  const paintFocusRing = (centreX: number, centreY: number, radius: number) =>
    forDisc(centreX, centreY, radius + 1, (x, y, distance) => {
      if (distance * (radius + 1) > radius) paint(x, y, FOCUS_RING);
    });

  function drawShoulders() {
    for (const { input, isRight, centreY, halfHeight, halfWidth } of SHOULDERS) {
      const isFocused = focused.includes(input);
      forBox(0, 0, COLUMNS, 18, (x, y) => {
        const fromEdge = isRight ? COLUMNS - 1 - x : x;
        const distance = distanceToRoundedBox(fromEdge, y, 24, centreY, halfWidth, halfHeight, 3);
        if (distance > 0) return;
        if (pressed.has(input)) paintPressed(x, y);
        else if (isFocused && distance > -1.1) paint(x, y, FOCUS_RING);
        else paintGrey(x, y, halfHeight === TRIGGER_HALF_HEIGHT ? 1 - y * 0.06 : 2.6 - (y - 8) * 0.25);
      });
    }
  }

  function drawBody() {
    forBox(0, 0, COLUMNS, ROWS, (x, y) => {
      const distance = distanceToBody(x, y);
      if (distance > 0) return;
      if (distance > -1.1) paint(x, y, y < 32 ? LIT_RIM : SHADED_RIM);
      else paintGrey(x, y, 2.35 - (y - 14) * 0.034);
    });
  }

  function drawTouchpad() {
    const left = 38;
    const top = 13;
    const right = 74;
    const bottom = 31;
    forBox(left, top, right - left + 1, bottom - top + 1, (x, y) => {
      const isSide = x === left || x === right;
      const isCorner = isSide && y === bottom;
      if (isCorner) return;
      if (isSide || y === bottom) paint(x, y, focused.includes('b17') ? FOCUS_RING : SHADED_RIM);
      else if (pressed.has('b17')) paintPressed(x, y);
      else paintGrey(x, y, 1.9 - (y - 13) * 0.03);
    });
    for (let i = 0; i < 4; i++) paint(53 + i * 2, 35, HOLE);
  }

  function drawMenuButtons() {
    for (const [input, x, y] of menuButtons) {
      const isFocused = focused.includes(input);
      if (hasTouchpad) {
        if (isFocused) forBox(x - 2, y - 3, 5, 8, (i, j) => paint(i, j, FOCUS_RING));
        forBox(x - 1, y - 2, 3, 6, (i, j) => paintHole(input, i, j));
      } else {
        forDisc(x, y, 2.3, (i, j) => paintHole(input, i, j));
        if (isFocused) paintFocusRing(x, y, 3.3);
      }
    }
    forDisc(MIDDLE, hasTouchpad ? 43 : 18, hasTouchpad ? 2.3 : 3.3, (x, y) => paintHole('b16', x, y));
  }

  function drawCross() {
    if (focused.includes('b12'))
      for (const [, x, y, width, height] of CROSS_ARMS)
        forBox(crossX + x - 1, crossY + y - 1, width + 2, height + 2, (i, j) => paint(i, j, FOCUS_RING));
    forBox(crossX - 2, crossY - 2, 5, 5, (x, y) => paint(x, y, HOLE));
    for (const [input, x, y, width, height] of CROSS_ARMS)
      forBox(crossX + x, crossY + y, width, height, (i, j) => paintHole(input, i, j));
    for (const [x, y] of CROSS_NOTCHES) paint(crossX + x, crossY + y, CROSS_NOTCH);
  }

  function drawStick(side: 'l' | 'r', button: string, x: number, y: number) {
    const dx = +pressed.has(side + '-right') - +pressed.has(side + '-left');
    const dy = +pressed.has(side + '-down') - +pressed.has(side + '-up');
    forDisc(x, y, 8.4, (i, j) => paint(i, j, STICK_WELL));
    forDisc(x + dx * 2, y + dy * 2, 6.4, (i, j, distance) => {
      const isRim = distance > 0.82;
      if (pressed.has(button) || ((dx || dy) && isRim)) paintPressed(i, j);
      else if (isRim) paint(i, j, LIT_RIM);
      else paintGrey(i, j, 1.1 + (j - y + 5) * 0.13);
    });
    if (focused.includes(button) || focused.includes(side + '-up')) paintFocusRing(x, y, 8.4);
  }

  function drawFaceButtons() {
    for (const [input, x, y] of faceButtons) {
      forDisc(x, y, 4.3, (i, j) => paintHole(input, i, j));
      context.fillStyle = pressed.has(input) ? PRESSED_SIGN : SIGN;
      glyphRows(inputName(input, id))?.forEach((row, j) =>
        [...row].forEach((dot, i) => {
          if (dot === 'x') context.fillRect(x + 0.5 + ((i - 3.5) * 2) / 3, y + 0.5 + ((j - 3.5) * 2) / 3, 2 / 3, 2 / 3);
        }),
      );
      if (focused.includes(input)) paintFocusRing(x, y, 5.4);
    }
  }

  function draw() {
    context.clearRect(0, 0, COLUMNS, ROWS);
    drawShoulders();
    drawBody();
    if (hasTouchpad) drawTouchpad();
    drawMenuButtons();
    drawCross();
    drawStick('l', 'b10', leftStickX, leftStickY);
    drawStick('r', 'b11', 72, 43);
    drawFaceButtons();
  }

  draw();
  return {
    el,
    showPressed(inputs) {
      pressed = new Set(inputs);
      draw();
    },
    showFocused(inputs) {
      focused = inputs;
      draw();
    },
  };
}
