import { Gamepads, controllerBrand } from '../../emulator/player/gamepads.ts';
import type { ControllerBrand } from '../../emulator/player/gamepads.ts';
import { createControllerDrawing } from '../../shared/controller-drawing.ts';
import type { ControllerDrawing } from '../../shared/controller-drawing.ts';
import { $, $$ } from '../../shared/dom.ts';
import { oneOf } from '../../shared/guards.ts';
import { reducedMotion } from '../../shared/media-queries.ts';
import { STEP_MS } from './drawing-player.ts';
import { keepSquaresWhole } from './whole-pixels.ts';

type Move = readonly [steps: number, ...pressed: string[]];

const PERFORMANCE: readonly Move[] = [
  [8, 'l-right'],
  [2, 'l-right', 'b0'],
  [7, 'l-right'],
  [2, 'l-right', 'b0'],
  [3, 'l-right', 'l-up'],
  [5],
  [2, 'b2'],
  [2],
  [2, 'b2'],
  [3],
  [4, 'b15'],
  [2],
  [3, 'b13'],
  [2, 'b13', 'b1'],
  [4],
  [7, 'l-left', 'b7'],
  [2, 'l-left', 'b7', 'b0'],
  [4, 'l-left'],
  [4],
  [2, 'b3'],
  [3],
  [6, 'r-right'],
  [4, 'r-up'],
  [4],
  [3, 'b4'],
  [3, 'b5'],
  [6],
  [2, 'b9'],
  [8],
];
const EXAMPLE_ID: Record<ControllerBrand, string> = {
  PlayStation: 'DualShock',
  Xbox: 'Xbox',
  Nintendo: 'Pro Controller',
  Controller: '',
};
const REST_AFTER_VISITOR_MS = 6000;
const DRAWING_COLUMNS = 113;
const MAX_SQUARE_PX = 6;

const isBrand = oneOf<ControllerBrand>('PlayStation', 'Xbox', 'Nintendo', 'Controller');

export function startControllerDemo(cell: HTMLElement): void {
  const place = $('.pad-place', cell);
  const brandButtons = $$('[data-make]', cell);
  let drawing: ControllerDrawing;
  let shownBrand: ControllerBrand | undefined;
  let isVisible = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let nextMove = 0;
  let visitorPlayedAt = -Infinity;

  function showBrand(brand: ControllerBrand) {
    if (brand === shownBrand) return;
    shownBrand = brand;
    drawing = createControllerDrawing(EXAMPLE_ID[brand]);
    place.replaceChildren(drawing.el);
    keepSquaresWhole(drawing.el, DRAWING_COLUMNS, MAX_SQUARE_PX);
    for (const button of brandButtons) button.setAttribute('aria-pressed', String(button.dataset.make === brand));
  }

  function perform() {
    timer = undefined;
    if (!isVisible || reducedMotion.matches) return;
    const wait = visitorPlayedAt + REST_AFTER_VISITOR_MS - performance.now();
    if (wait > 0) {
      timer = setTimeout(perform, wait);
      return;
    }
    const [steps, ...pressed] = PERFORMANCE[nextMove++ % PERFORMANCE.length] ?? [1];
    drawing.showPressed(pressed);
    timer = setTimeout(perform, steps * STEP_MS);
  }

  for (const button of brandButtons)
    button.addEventListener('click', () => {
      if (isBrand(button.dataset.make)) showBrand(button.dataset.make);
    });
  showBrand('PlayStation');
  const gamepads: Gamepads = new Gamepads(
    () => {
      if (!isVisible) return;
      visitorPlayedAt = performance.now();
      drawing.showPressed(gamepads.heldSince.keys());
    },
    (gamepad) => {
      if (gamepad) {
        showBrand(controllerBrand(gamepad.id));
        return;
      }
      visitorPlayedAt = -Infinity;
      drawing.showPressed([]);
    },
  );
  new IntersectionObserver(([entry]) => {
    isVisible = entry?.isIntersecting ?? false;
    if (isVisible && !timer) perform();
  }).observe(place);
}
