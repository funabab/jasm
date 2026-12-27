import type { Pair } from '../../emulator/player/rotation.ts';
import { getElementOf } from '../../shared/dom.ts';
import { dissolve } from '../../shared/dither.ts';
import { h } from '../../shared/elements.ts';
import { getContext2d } from '../../shared/canvas.ts';
import { storedGamePicture } from '../games/live-preview.ts';
import { attachBoard, boards, coverOf, createBoard, drawInGreyDots, removeBoards, sizeBoard } from './boards.ts';
import type { Board } from './boards.ts';
import { createCoverGlow } from './cover-glow.ts';
import type { GameOrPending } from './library-games.ts';
import { atDistance, layout, SCALE_BY_DISTANCE } from './shelf-layout.ts';
import { gameAt, isRing, shelf } from './shelf-state.ts';

const BOARDS_ON_EACH_SIDE = 3;
const PHOTO_SAMPLE: Pair = [12, 16];
const DARKEST_USEFUL_PHOTO = 22;
const PHOTO_APPEARS_MS = 520;
const COLOURS_APPEAR_MS = 260;
const GLOW_REACH_ON_PHONE = 150;

const setGlow = createCoverGlow(getElementOf(HTMLCanvasElement, '.glow'), () => {
  const board = boards.get(shelf.target);
  if (!board || shelf.isBehindGame) return null;
  const liveCanvas = board.previewState === 'playing' && board.previewHolder.querySelector('canvas');
  return {
    source: liveCanvas || board.photo || coverOf(board.game),
    rect: board.el.getBoundingClientRect(),
    reach: layout.isTall ? GLOW_REACH_ON_PHONE : layout.gapByDistance[0],
    isMoving: !!liveCanvas,
  };
});
export const updateGlow = (): void => setGlow(!shelf.isBehindGame && shelf.camera === shelf.target);
export const turnGlowOff = (): void => setGlow(false);

function isNearlyBlack(photo: HTMLCanvasElement): boolean | null {
  const [width, height] = PHOTO_SAMPLE;
  const context = new OffscreenCanvas(width, height).getContext('2d');
  if (!context) return null;
  context.drawImage(photo, 0, 0, width, height);
  const pixels = context.getImageData(0, 0, width, height).data;
  let luminance = 0;
  for (let i = 0; i < pixels.length; i += 4)
    luminance += (pixels[i] ?? 0) * 0.3 + (pixels[i + 1] ?? 0) * 0.59 + (pixels[i + 2] ?? 0) * 0.11;
  return luminance / (width * height) < DARKEST_USEFUL_PHOTO;
}

export async function showPhoto(
  board: Board,
  blob: Blob,
  { isImmediate = false, replacesPhoto = false } = {},
): Promise<void> {
  if (board.photo && !replacesPhoto) return;
  const bitmap = await createImageBitmap(blob).catch(() => null);
  if (!bitmap) return;
  const photo = h('canvas', { width: bitmap.width, height: bitmap.height });
  getContext2d(photo).drawImage(bitmap, 0, 0);
  bitmap.close();
  const isTooDark = isNearlyBlack(photo);
  if (isTooDark === null || (isTooDark && !replacesPhoto)) return;
  board.photo = photo;
  sizeBoard(board, [photo.width, photo.height]);
  board.photoCanvas.classList.add('on');
  placeBoards();
  if (!isImmediate && board.position === shelf.target) await dissolve(board.photoCanvas, true, PHOTO_APPEARS_MS);
  if (board.position === shelf.target) updateGlow();
}

export function putGameOnBoard(board: Board, game: GameOrPending): void {
  board.game = game;
  board.gameWidth = board.gameHeight = 0;
  if (!game.pending && !game.adult) {
    if (game.thumb) void showPhoto(board, game.thumb, { isImmediate: true });
    else
      void storedGamePicture(game).then((blob) => {
        if (blob && boards.get(board.position) === board) void showPhoto(board, blob, { isImmediate: true });
      });
  }
  sizeBoard(board);
}

function addBoard(position: number) {
  if (boards.has(position)) return;
  const game = gameAt(position);
  if (!game) return;
  const board = createBoard(position, game);
  putGameOnBoard(board, game);
  attachBoard(board);
}

function layOutRow(row: Board[]) {
  let middle = 0;
  let previous: Board | undefined;
  for (const board of row) {
    const distance = board.position - shelf.camera;
    board.halfShownWidth = (board.width * atDistance(SCALE_BY_DISTANCE, distance)) / 2;
    if (previous) {
      const furtherOfBoth = Math.max(Math.abs(distance), Math.abs(distance - 1));
      const gap = atDistance(layout.gapByDistance, Math.max(0, furtherOfBoth - 1));
      middle += previous.halfShownWidth + gap + board.halfShownWidth;
    }
    board.middleInRow = middle;
    previous = board;
  }
}

function middleOfCamera(): number {
  const nearest = Math.floor(shelf.camera);
  const before = boards.get(nearest);
  const after = boards.get(Math.ceil(shelf.camera));
  if (!before || !after) return (before ?? after)?.middleInRow ?? 0;
  return before.middleInRow + (after.middleInRow - before.middleInRow) * (shelf.camera - nearest);
}

export function placeBoards(): void {
  if (shelf.isBehindGame) return;
  const { camera, gameCount } = shelf;
  const isStill = camera === shelf.target && !shelf.isHeld;
  const reach = layout.isFlat ? 0 : BOARDS_ON_EACH_SIDE;
  for (let position = Math.floor(camera) - reach; position <= Math.ceil(camera) + reach; position++)
    if (Math.abs(position - camera) <= reach + 0.5 && (isRing() || (position >= 0 && position < gameCount)))
      addBoard(position);
  removeBoards((position) => Math.abs(position - camera) > reach + 0.6);

  const row = [...boards.values()].sort((a, b) => a.position - b.position);
  layOutRow(row);
  const middle = middleOfCamera();
  for (const board of row) {
    const distance = Math.abs(board.position - camera);
    const scale = atDistance(SCALE_BY_DISTANCE, distance);
    const left = Math.round(layout.centreX + board.middleInRow - middle - (board.width * scale) / 2);
    const top = Math.round(layout.centreY - (board.height * scale) / 2);
    const isInFront = distance < 0.5;
    board.el.style.transform = `translate(${left}px,${top}px) scale(${scale})`;
    board.el.style.zIndex = String(isInFront ? 11 : 9 - Math.round(distance));
    if (isStill && distance) drawInGreyDots(board, Math.min(3, Math.round(distance)));
    else if (board.greyMadeForDistance === null) drawInGreyDots(board, Math.max(1, Math.min(3, Math.round(distance))));
    if (isInFront !== board.isInFront) {
      const isNew = board.isInFront === undefined;
      board.isInFront = isInFront;
      board.el.classList.toggle('focus', isInFront);
      dissolve(board.greyCanvas, !isInFront, isNew ? 0 : COLOURS_APPEAR_MS);
    }
  }
}
