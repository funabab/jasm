import { getContext2d } from '../../shared/canvas.ts';
import { RIDE_LAYOUT } from '../art/ride-layout.ts';
import piecesUrl from '../art/ride.webp?url';
import boardPicturesUrl from '../art/boards.webp?url';
import { BILLBOARD_GAMES } from './billboard-games.ts';

type Area = readonly [left: number, top: number, width: number, height: number];

export interface Piece {
  width: number;
  height: number;
  tones: Uint8Array;
  mask: Uint8Array;
}

export interface BoardPicture {
  colours: Uint32Array;
  tones: Uint8Array;
}

export interface RidePictures {
  pieces: Record<keyof typeof RIDE_LAYOUT.pieces, Piece>;
  boardPictures: BoardPicture[];
}

export const [PANEL_WIDTH, PANEL_HEIGHT] = RIDE_LAYOUT.panelSize;

export const packColour = (red: number, green: number, blue: number): number =>
  ((255 << 24) | (blue << 16) | (green << 8) | red) >>> 0;

async function loadPixels(url: string): Promise<ImageData> {
  const picture = new Image();
  picture.src = url;
  await picture.decode();
  const canvas = document.createElement('canvas');
  canvas.width = picture.width;
  canvas.height = picture.height;
  const context = getContext2d(canvas, { willReadFrequently: true });
  context.drawImage(picture, 0, 0);
  return context.getImageData(0, 0, picture.width, picture.height);
}

function cutPiece(sheet: ImageData, [left, top, width, height]: Area): Piece {
  const tones = new Uint8Array(width * height);
  const mask = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const inSheet = ((top + Math.floor(i / width)) * sheet.width + left + (i % width)) * 4;
    tones[i] = sheet.data[inSheet] ?? 0;
    mask[i] = (sheet.data[inSheet + 1] ?? 0) > 127 ? 1 : 0;
  }
  return { width, height, tones, mask };
}

function cutBoardPicture(sheet: ImageData, index: number): BoardPicture {
  const colours = new Uint32Array(PANEL_WIDTH * PANEL_HEIGHT);
  const tones = new Uint8Array(PANEL_WIDTH * PANEL_HEIGHT);
  for (let i = 0; i < colours.length; i++) {
    const inSheet = (Math.floor(i / PANEL_WIDTH) * sheet.width + index * PANEL_WIDTH + (i % PANEL_WIDTH)) * 4;
    const red = sheet.data[inSheet] ?? 0;
    const green = sheet.data[inSheet + 1] ?? 0;
    const blue = sheet.data[inSheet + 2] ?? 0;
    colours[i] = packColour(red, green, blue);
    tones[i] = Math.min(255, 26 + (0.3 * red + 0.59 * green + 0.11 * blue) * 0.86);
  }
  return { colours, tones };
}

export async function loadRidePictures(): Promise<RidePictures> {
  const [sheet, boardSheet] = await Promise.all([loadPixels(piecesUrl), loadPixels(boardPicturesUrl)]);
  const areas = RIDE_LAYOUT.pieces;
  return {
    pieces: {
      wall: cutPiece(sheet, areas.wall),
      rider: cutPiece(sheet, areas.rider),
      board: cutPiece(sheet, areas.board),
      palm: cutPiece(sheet, areas.palm),
      palm2: cutPiece(sheet, areas.palm2),
      lamp: cutPiece(sheet, areas.lamp),
      town: cutPiece(sheet, areas.town),
      verge: cutPiece(sheet, areas.verge),
    },
    boardPictures: BILLBOARD_GAMES.map((_, index) => cutBoardPicture(boardSheet, index)),
  };
}
