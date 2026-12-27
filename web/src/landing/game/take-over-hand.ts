import type { Pair } from '../../emulator/player/rotation.ts';
import { bayerThreshold } from '../../shared/bayer.ts';
import { getContext2d } from '../../shared/canvas.ts';
import { dissolve } from '../../shared/dither.ts';
import { $, getElementOf } from '../../shared/dom.ts';
import { reducedMotion } from '../../shared/media-queries.ts';

const HAND = [
  '    oo        ',
  '   o##o       ',
  '   o##o       ',
  '   o##o       ',
  '   o##ooo     ',
  '   o##o##ooo  ',
  ' oo o##o##o##o',
  'o##oo##o##o##o',
  'o###o########o',
  ' o##o########o',
  '  o##########o',
  '  o#########:o',
  '   o########:o',
  '   o#######:o ',
  '    o#####::o ',
  '    o::::::o  ',
  '    oooooooo  ',
];
const HAND_COLOURS: Record<string, string> = { o: '#101010', ':': '#a8a8a8', '#': '#f2f2f2' };
const HAND_COLUMNS = 14;
const HAND_DOT_PX = 3;
const FINGERTIP: Pair = [4.5, 1];

const RING_DOT_PX = 6;
const RING_COLOUR = '#f2f2f2';
const STEP_MS = 50;
const ROUND_STEPS = 30;
const FIRST_ROUND_STARTS_AT = 4;
const TAPS: readonly (readonly [from: number, to: number])[] = [
  [12, 15],
  [18, 21],
];
const isNearKey = (step: number) => step > 9 && step < 23;
const RING_STEPS = 9;
const BURST_STEPS = 8;
const NONE = -1;

function drawHand(canvas: HTMLCanvasElement): void {
  canvas.width = HAND_COLUMNS;
  canvas.height = HAND.length;
  const context = getContext2d(canvas);
  for (const [y, row] of HAND.entries())
    for (const [x, sign] of [...row].entries()) {
      const colour = HAND_COLOURS[sign];
      if (!colour) continue;
      context.fillStyle = colour;
      context.fillRect(x, y, 1, 1);
    }
}

const snapToDots = (px: number) => Math.round(px / HAND_DOT_PX) * HAND_DOT_PX;

export function createTakeOverHand(over: HTMLElement, onTake: () => void): (isOffered: boolean) => void {
  const playKey = $('.take', over);
  const ringCanvas = getElementOf(HTMLCanvasElement, '.rings', over);
  const handCanvas = getElementOf(HTMLCanvasElement, '.hand', over);
  const shade = $('.shade', over);
  const rings = getContext2d(ringCanvas);
  drawHand(handCanvas);

  let isOffered = false;
  let isVisible = false;
  let isPressed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let step = 0;
  let ringStep = NONE;
  let burstStep = NONE;
  let width = 0;
  let height = 0;

  function fit() {
    width = over.clientWidth;
    height = over.clientHeight;
    ringCanvas.width = Math.ceil(width / RING_DOT_PX);
    ringCanvas.height = Math.ceil(height / RING_DOT_PX);
    draw();
  }

  function drawRing(radius: number, thickness: number, faded: number) {
    const halfKeyWidth = playKey.offsetWidth / 2;
    const halfKeyHeight = playKey.offsetHeight / 2;
    for (let y = 0; y < ringCanvas.height; y++)
      for (let x = 0; x < ringCanvas.width; x++) {
        const fromKey = Math.hypot(
          Math.max(0, Math.abs((x + 0.5) * RING_DOT_PX - width / 2) - halfKeyWidth),
          Math.max(0, Math.abs((y + 0.5) * RING_DOT_PX - height / 2) - halfKeyHeight),
        );
        const density = (1 - Math.abs(fromKey - radius) / thickness) * (1 - faded);
        if (fromKey > 0 && density > bayerThreshold(x, y)) rings.fillRect(x, y, 1, 1);
      }
  }

  function placeHand(x: number, y: number) {
    const left = snapToDots(x) - FINGERTIP[0] * HAND_DOT_PX;
    const top = snapToDots(y) - FINGERTIP[1] * HAND_DOT_PX;
    handCanvas.style.transform = `translate(${left}px, ${top}px)`;
  }

  function draw() {
    if (!width || (!isOffered && burstStep === NONE)) return;
    const halfKeyWidth = playKey.offsetWidth / 2;
    const halfKeyHeight = playKey.offsetHeight / 2;
    const inRound = step % ROUND_STEPS;
    const isStill = reducedMotion.matches;
    const isTapping = !isStill && TAPS.some(([from, to]) => inRound >= from && inRound < to);
    const drawnBackPx = isStill || isTapping ? 0 : isNearKey(inRound) ? 9 : 18;
    if (isTapping && TAPS.some(([from]) => inRound === from)) ringStep = 0;
    else if (ringStep !== NONE && ++ringStep > RING_STEPS) ringStep = NONE;
    playKey.classList.toggle('down', isTapping || isPressed);
    const keyLeft = snapToDots(width / 2 - halfKeyWidth);
    const keyTop = snapToDots(height / 2 - halfKeyHeight);
    playKey.style.transform = `translate(${keyLeft}px, ${keyTop}px)`;
    placeHand(width / 2 + halfKeyWidth * 0.66 + drawnBackPx, height / 2 + halfKeyHeight * 0.5 + drawnBackPx);
    rings.clearRect(0, 0, ringCanvas.width, ringCanvas.height);
    rings.fillStyle = RING_COLOUR;
    if (ringStep !== NONE) drawRing(10 + ringStep * 9, 13, ringStep / 11);
    if (burstStep !== NONE) drawRing(burstStep * (Math.max(width, height) / 7), 70, burstStep / 10);
  }

  const mustMove = () => isOffered || burstStep !== NONE;

  function advance() {
    timer = undefined;
    step++;
    if (burstStep !== NONE && ++burstStep > BURST_STEPS) {
      burstStep = NONE;
      rings.clearRect(0, 0, ringCanvas.width, ringCanvas.height);
    }
    draw();
    if (mustMove() && isVisible && !document.hidden) timer = setTimeout(advance, STEP_MS);
  }

  const wake = () => {
    if (!timer && mustMove()) advance();
  };

  over.addEventListener('pointerdown', () => {
    isPressed = true;
    draw();
  });
  addEventListener('pointerup', () => {
    isPressed = false;
  });
  over.addEventListener('click', () => {
    if (isOffered) onTake();
  });
  new IntersectionObserver(([entry]) => {
    isVisible = !!entry?.isIntersecting;
    if (isVisible) wake();
  }).observe(over);
  new ResizeObserver(fit).observe(over);
  document.addEventListener('visibilitychange', wake);
  reducedMotion.addEventListener('change', wake);

  return (shouldOffer) => {
    if (shouldOffer === isOffered) return;
    isOffered = shouldOffer;
    step = FIRST_ROUND_STARTS_AT;
    ringStep = NONE;
    over.classList.toggle('on', isOffered);
    if (isOffered) {
      over.hidden = false;
      fit();
      dissolve(shade, true, 420);
      dissolve(playKey, true, 300);
      dissolve(handCanvas, true, 300);
    } else {
      if (!reducedMotion.matches) burstStep = 0;
      dissolve(shade, false, 420);
      dissolve(playKey, false, 200);
      dissolve(handCanvas, false, 0);
    }
    wake();
  };
}
