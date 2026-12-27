import { parseSize } from '../../emulator/discovery/phone-screen-sizes.ts';
import type { Game } from '../../emulator/games/game.ts';
import { turnedSize } from '../../emulator/player/rotation.ts';
import type { Pair } from '../../emulator/player/rotation.ts';
import { bayerThreshold } from '../../shared/bayer.ts';
import { getContext2d } from '../../shared/canvas.ts';
import { $ } from '../../shared/dom.ts';
import { h } from '../../shared/elements.ts';
import type { PreviewState } from '../games/live-preview.ts';
import { coverSize, paintCover } from './covers.ts';
import type { GameOrPending } from './library-games.ts';
import { layout, SCALE_BY_DISTANCE } from './shelf-layout.ts';

export interface Board {
  position: number;
  game: GameOrPending;
  el: HTMLElement;
  coverCanvas: HTMLCanvasElement;
  photoCanvas: HTMLCanvasElement;
  previewHolder: HTMLElement;
  greyCanvas: HTMLCanvasElement;
  progressLine: HTMLElement;
  photo: HTMLCanvasElement | null;
  greyMadeForDistance: number | null;
  previewState: PreviewState | null;
  isInFront: boolean | undefined;
  gameWidth: number;
  gameHeight: number;
  width: number;
  height: number;
  halfShownWidth: number;
  middleInRow: number;
}

const USUAL_SCREEN: Pair = [240, 320];
const BLANK_COVER: Pair = [60, 80];
const COVERS_KEPT = 40;
const MAX_WHOLE_PIXEL_SCALE = 8;

const GREY_DOT_CSS_PX = 3;
const GREY_RAMP = [23, 36, 52, 72, 98, 128, 160, 194, 228];
const GREY_GAIN_BY_DISTANCE = [0.62, 0.62, 0.4, 0.26];

const shelfElement = $('#shelf');
export const boards = new Map<number, Board>();
const coversById = new Map<string, HTMLCanvasElement>();

export function coverOf(game: GameOrPending): HTMLCanvasElement {
  const kept = game.pending ? undefined : coversById.get(game.id);
  if (kept) return kept;
  const canvas = document.createElement('canvas');
  if (!game.title) {
    [canvas.width, canvas.height] = BLANK_COVER;
    const context = getContext2d(canvas);
    context.fillStyle = '#242424';
    context.fillRect(0, 0, ...BLANK_COVER);
    return canvas;
  }
  paintCover(game, canvas, ...coverSize(game));
  if (game.pending) return canvas;
  coversById.set(game.id, canvas);
  const [oldest] = coversById.keys();
  if (coversById.size > COVERS_KEPT && oldest !== undefined) coversById.delete(oldest);
  return canvas;
}

function drawInWholePixels(source: HTMLCanvasElement, target: HTMLCanvasElement, cssWidth: number) {
  const neededScale = Math.ceil((cssWidth * layout.pixelRatio) / source.width);
  const scale = Math.max(1, Math.min(MAX_WHOLE_PIXEL_SCALE, neededScale));
  target.width = source.width * scale;
  target.height = source.height * scale;
  const context = getContext2d(target);
  context.imageSmoothingEnabled = false;
  context.drawImage(source, 0, 0, target.width, target.height);
}

export function createBoard(position: number, game: GameOrPending): Board {
  const board: Board = {
    position,
    game,
    el: h('div.board'),
    coverCanvas: h('canvas'),
    photoCanvas: h('canvas.photo'),
    previewHolder: h('div.screen'),
    greyCanvas: h('canvas.grey'),
    progressLine: h('i.load'),
    photo: null,
    greyMadeForDistance: null,
    previewState: null,
    isInFront: undefined,
    gameWidth: 0,
    gameHeight: 0,
    width: 0,
    height: 0,
    halfShownWidth: 0,
    middleInRow: 0,
  };
  board.el.append(board.coverCanvas, board.photoCanvas, board.previewHolder, board.greyCanvas, board.progressLine);
  boards.set(position, board);
  return board;
}

export const attachBoard = (board: Board): void => shelfElement.append(board.el);

export function removeBoards(isUnwanted: (position: number) => boolean): void {
  for (const [position, board] of boards)
    if (isUnwanted(position)) {
      board.el.remove();
      boards.delete(position);
    }
}

export function sizeBoard(board: Board, gameSize?: Pair): void {
  if (gameSize?.every(Boolean)) [board.gameWidth, board.gameHeight] = gameSize;
  else if (!board.gameWidth) {
    const { turn = '', screen = '' }: Partial<Game> = board.game.pending ? {} : board.game;
    [board.gameWidth, board.gameHeight] = turnedSize(turn, ...(parseSize(screen) ?? USUAL_SCREEN));
  }
  const { gameHeight, maxGameWidth, pixelRatio } = layout;
  const scale = Math.min(gameHeight / board.gameHeight, maxGameWidth / board.gameWidth);
  const toWholeDevicePixels = (length: number) => Math.round(length * scale * pixelRatio) / pixelRatio;
  board.width = toWholeDevicePixels(board.gameWidth);
  board.height = toWholeDevicePixels(board.gameHeight);
  board.el.style.width = `${board.width}px`;
  board.el.style.height = `${board.height}px`;
  drawInWholePixels(coverOf(board.game), board.coverCanvas, board.width);
  if (board.photo) drawInWholePixels(board.photo, board.photoCanvas, board.width);
  board.greyMadeForDistance = null;
}

export function drawInGreyDots(board: Board, distance: number): void {
  if (board.greyMadeForDistance === distance) return;
  board.greyMadeForDistance = distance;
  const scale = SCALE_BY_DISTANCE[distance] ?? 1;
  const gain = GREY_GAIN_BY_DISTANCE[distance] ?? 1;
  const columns = Math.max(8, Math.round((board.width * scale) / GREY_DOT_CSS_PX));
  const rows = Math.max(8, Math.round((board.height * scale) / GREY_DOT_CSS_PX));
  const canvas = board.greyCanvas;
  canvas.width = columns;
  canvas.height = rows;
  const context = getContext2d(canvas, { willReadFrequently: true });
  context.imageSmoothingQuality = 'high';
  context.drawImage(board.photo ?? coverOf(board.game), 0, 0, columns, rows);
  const image = context.getImageData(0, 0, columns, rows);
  const pixels = image.data;
  for (let i = 0, dot = 0; i < pixels.length; i += 4, dot++) {
    const luminance = 0.2126 * pixels[i]! + 0.7152 * pixels[i + 1]! + 0.0722 * pixels[i + 2]!;
    const threshold = bayerThreshold(dot % columns, dot / columns);
    const step = Math.min(8, Math.floor(0.35 + (luminance / 255) * gain * 8 + threshold));
    pixels[i] = pixels[i + 1] = pixels[i + 2] = GREY_RAMP[step]!;
    pixels[i + 3] = 255;
  }
  context.putImageData(image, 0, 0);
}

export function boardOf(element: Element | undefined): Board | undefined {
  const el = element?.closest('.board');
  return [...boards.values()].find((board) => board.el === el);
}
