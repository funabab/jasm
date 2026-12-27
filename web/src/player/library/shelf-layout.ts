import { $ } from '../../shared/dom.ts';

export type ByDistance = readonly [number, number, number, number];
interface ShelfLayout {
  width: number;
  isTall: boolean;
  isFlat: boolean;
  pixelRatio: number;
  gameHeight: number;
  maxGameWidth: number;
  centreX: number;
  centreY: number;
  gapByDistance: ByDistance;
  distanceToNextGame: number;
}

const USUAL_GAME_RATIO = 0.75;
const GAP_ABOVE_CAPTION = 28;

export const SCALE_BY_DISTANCE: ByDistance = [1, 0.6, 0.42, 0.3];
export const libraryElement = $('#library');
export const captionElement = $('.now');
export const barElement = $('.top');

export let layout: ShelfLayout;

export function measureShelf(): void {
  const width = innerWidth;
  const height = innerHeight;
  const isTall = height > width * 1.05;
  const isFlat = !isTall && height < 500;
  libraryElement.classList.toggle('tall', isTall);
  libraryElement.classList.toggle('flat', isFlat);
  const barHeight = barElement.offsetHeight;
  const captionHeight = captionElement.offsetHeight;
  let gameHeight: number;
  let centreX = width / 2;
  let centreY: number;
  let captionTop = '';
  if (isFlat) {
    gameHeight = height - barHeight - 24;
    centreX = width * 0.3;
    centreY = barHeight + 4 + gameHeight / 2;
  } else if (isTall) {
    const room = height - barHeight - captionHeight;
    gameHeight = Math.min((width * 0.82) / USUAL_GAME_RATIO, room - 48, 760);
    centreY = barHeight + room / 2;
  } else {
    gameHeight = Math.min(height * 0.58, height - barHeight - captionHeight - 52, 820);
    const spare = height - barHeight - gameHeight - GAP_ABOVE_CAPTION - captionHeight;
    centreY = barHeight + spare / 2 + gameHeight / 2;
    captionTop = `${Math.round(centreY + gameHeight / 2 + GAP_ABOVE_CAPTION)}px`;
  }
  captionElement.style.top = captionTop;

  const usualGameWidth = gameHeight * USUAL_GAME_RATIO;
  const gapByDistance: ByDistance = isTall
    ? [(width - usualGameWidth) / 2 + 12, 24, 24, 24]
    : [gameHeight * 0.24, gameHeight * 0.1, gameHeight * 0.07, gameHeight * 0.07];
  layout = {
    width,
    isTall,
    isFlat,
    pixelRatio: devicePixelRatio,
    gameHeight,
    maxGameWidth: isTall ? width * 0.92 : gameHeight * 0.9,
    centreX,
    centreY,
    gapByDistance,
    distanceToNextGame:
      (usualGameWidth * SCALE_BY_DISTANCE[0]) / 2 + gapByDistance[0] + (usualGameWidth * SCALE_BY_DISTANCE[1]) / 2,
  };
}

export function atDistance(values: ByDistance, distance: number): number {
  const steps = Math.min(3, Math.abs(distance));
  const nearer = Math.min(2, Math.floor(steps));
  const from = values[nearer] ?? 0;
  return from + ((values[nearer + 1] ?? 0) - from) * (steps - nearer);
}
