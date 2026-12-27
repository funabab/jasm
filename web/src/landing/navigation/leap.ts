import { bayerThreshold } from '../../shared/bayer.ts';
import { $ } from '../../shared/dom.ts';

export const CROUCH_STEPS = 2;
export const STEPS_UNTIL_INSIDE = 10;
export const LEAP_STEPS = 18;
const STEPS_BUTTON_IS_DOWN = 3;
const STEPS_UNTIL_TEXT_TURNS = STEPS_UNTIL_INSIDE + 4;

const FLOOD_DOT_PX = 3;
const FLOOD_FRONT_DOTS = 8;
const FLOOD_COLOUR = '#b8544e';

export interface ButtonFlood {
  fit(): void;
  show(leapStep: number): void;
}

export function createButtonFlood(button: HTMLElement): ButtonFlood {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  canvas.className = 'wipe flood';
  canvas.setAttribute('aria-hidden', 'true');
  $('span', button).before(canvas);

  function draw(leapStep: number) {
    const { width, height } = canvas;
    context?.clearRect(0, 0, width, height);
    if (!context || leapStep < STEPS_UNTIL_INSIDE || leapStep >= LEAP_STEPS) return;
    const filled = (leapStep - STEPS_UNTIL_INSIDE) / (LEAP_STEPS - STEPS_UNTIL_INSIDE);
    const radius = filled * (width / 2 + 9);
    context.fillStyle = FLOOD_COLOUR;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const depth = (radius + 5 - Math.hypot(x + 0.5 - width / 2, y + 0.5 - height / 2)) / FLOOD_FRONT_DOTS;
        if (depth > bayerThreshold(x, y)) context.fillRect(x, y, 1, 1);
      }
  }

  function setReached(isReached: boolean) {
    if (isReached === button.classList.contains('reached')) return;
    button.classList.toggle('reached', isReached);
    button.dispatchEvent(new Event('relit'));
  }

  return {
    fit() {
      const box = button.getBoundingClientRect();
      canvas.width = Math.ceil(box.width / FLOOD_DOT_PX);
      canvas.height = Math.ceil(box.height / FLOOD_DOT_PX);
      canvas.style.width = `${canvas.width * FLOOD_DOT_PX}px`;
      canvas.style.height = `${canvas.height * FLOOD_DOT_PX}px`;
    },
    show(leapStep) {
      draw(leapStep);
      const isDown = leapStep >= STEPS_UNTIL_INSIDE && leapStep < STEPS_UNTIL_INSIDE + STEPS_BUTTON_IS_DOWN;
      button.classList.toggle('hit', isDown);
      button.classList.toggle('turning', leapStep >= STEPS_UNTIL_TEXT_TURNS);
      setReached(leapStep === LEAP_STEPS);
    },
  };
}
