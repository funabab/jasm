import { bayerThreshold, bayerThreshold8x8 } from '../../shared/bayer.ts';
import { getContext2d } from '../../shared/canvas.ts';
import { reducedMotion } from '../../shared/media-queries.ts';
import { wrap } from '../../shared/numbers.ts';
import { RIDE_LAYOUT } from '../art/ride-layout.ts';
import { PANEL_HEIGHT, PANEL_WIDTH, packColour } from './ride-pieces.ts';
import type { BoardPicture, Piece, RidePictures } from './ride-pieces.ts';

export interface Board {
  number: number;
  x: number;
  y: number;
  game: number;
}

export interface RideMoment {
  seconds: number;
  travelled: number;
  colourLevels: ReadonlyMap<number, number>;
}

interface Size {
  columns: number;
  rows: number;
  top: number;
  seatX: number;
}

interface LayOptions {
  isTiled?: boolean;
  gain?: number;
  light?: Float32Array | null;
}

export const NARROW_COLUMNS = 300;
export const FULL_COLOUR = 16;
const FAR = 0;
const NEAR = 1;
const RED = 2;
const FAR_GREYS = [18, 38, 58, 82, 110, 140, 172, 204, 236];
const NEAR_GREYS = [9, 18, 32, 50, 74, 106, 146, 192, 236];
const REDS = [packColour(18, 18, 18), packColour(74, 37, 35), packColour(140, 68, 64), packColour(190, 92, 86)];
const DITHER = Uint8Array.from({ length: 64 }, (_, i) => Math.round(bayerThreshold8x8(i & 7, i >> 3) * 31));

const PALM_SPACING = 170;
const BOARD_SPACING = 250;
const LAMP_SPACING = 470;
const TOWN_PACE = 0.1;
const PALM_PACE = 0.55;
const VERGE_PACE = 0.8;
const LAMP_PACE = 1.9;

const noise = (n: number): number => {
  const value = Math.sin(n * 127.1) * 43758.5453;
  return value - Math.floor(value);
};
const CHANCES = Float32Array.from({ length: 4096 }, (_, n) => noise(n + 1));

export class RidePainter {
  readonly canvas = document.createElement('canvas');
  boards: Board[] = [];
  columns = 0;
  rows = 0;
  top = 0;
  seatX = 0;

  private readonly context = getContext2d(this.canvas, { alpha: false });
  private readonly pieces: RidePictures['pieces'];
  private readonly boardPictures: BoardPicture[];
  private tones = new Uint8Array(0);
  private kinds = new Uint8Array(0);
  private colours = new Uint32Array(0);
  private light = new Float32Array(0);
  private image = new ImageData(1, 1);
  private pixels = new Uint32Array(0);

  constructor({ pieces, boardPictures }: RidePictures) {
    this.pieces = pieces;
    this.boardPictures = boardPictures;
  }

  resize({ columns, rows, top, seatX }: Size): void {
    this.columns = columns;
    this.rows = rows;
    this.top = top;
    this.seatX = seatX;
    this.canvas.width = columns;
    this.canvas.height = rows;
    this.tones = new Uint8Array(columns * rows);
    this.kinds = new Uint8Array(columns * rows);
    this.colours = new Uint32Array(columns * rows);
    this.light = new Float32Array(columns);
    this.image = this.context.createImageData(columns, rows);
    this.pixels = new Uint32Array(this.image.data.buffer);
  }

  draw({ seconds, travelled, colourLevels }: RideMoment): void {
    this.tones.fill(0);
    this.kinds.fill(FAR);
    this.colours.fill(0);
    this.paintSkyAndSea(seconds);
    this.layCoast(travelled);
    this.layBoards(travelled, colourLevels);
    this.layLamps(travelled);
    this.layBus(seconds);
    this.showAsDots();
  }

  private paintSkyAndSea(seconds: number): void {
    const { columns, top, tones, kinds } = this;
    const { seaTop, roadTop, moon } = RIDE_LAYOUT;
    const [moonY, moonRadius] = moon;
    const moonX = Math.round(this.seatX - (columns < NARROW_COLUMNS ? 110 : 150));
    const drift = Math.floor(seconds * 9);
    const flicker = Math.floor(seconds * 2.4) * 117;
    for (let y = Math.max(0, -top); y < roadTop; y++) {
      const rowStart = (y + top) * columns;
      const isSea = y >= seaTop;
      const base = isSea ? 26 + (y - seaTop) * 0.5 : Math.max(0, (y / seaTop) ** 2.2 * 92);
      const fromMoonY = y - moonY;
      for (let x = 0; x < columns; x++) {
        const fromMoonX = x - moonX;
        let tone = base;
        if (isSea) {
          const inReflection = Math.abs(fromMoonX) / (18 + (y - seaTop) * 1.5);
          const chance = CHANCES[(((x + drift) >> 2) * 31 + y * 1573 + flicker) & 4095]!;
          tone += chance > 0.62 ? 46 * Math.max(0, 1 - Math.abs(fromMoonX) / 260) + 14 : 0;
          if (inReflection < 1 && chance > 0.35 + inReflection * 0.5) {
            kinds[rowStart + x] = RED;
            tone = 210 * (1 - inReflection * 0.5);
          }
        } else {
          const squaredDistance = fromMoonX * fromMoonX + fromMoonY * fromMoonY;
          if (squaredDistance < moonRadius * moonRadius) {
            kinds[rowStart + x] = RED;
            tone = 235 - Math.max(0, fromMoonY) * 1.2;
          } else tone += 5200 / (squaredDistance ** 0.5 + 40) - 24;
          const isStar = tone < 12 && y > 12 && CHANCES[(x * 73 + y * 1319) & 4095]! > 0.9975;
          if (isStar) tone = 190;
        }
        tones[rowStart + x] = tone < 0 ? 0 : tone > 255 ? 255 : tone;
      }
    }
  }

  private layCoast(travelled: number): void {
    const { town, palm, palm2, verge } = this.pieces;
    const { seaTop, roadTop } = RIDE_LAYOUT;
    this.lay(town, travelled * TOWN_PACE, seaTop - town.height + 3, FAR, { isTiled: true, gain: 0.8 });
    const palmsMoved = travelled * PALM_PACE;
    for (let i = Math.floor(-palmsMoved / PALM_SPACING) - 1; i * PALM_SPACING + palmsMoved < this.columns + 60; i++) {
      const piece = noise(i * 3.7) > 0.45 ? palm : palm2;
      this.lay(piece, i * PALM_SPACING + noise(i) * 80 + palmsMoved, roadTop - piece.height + 4, NEAR);
    }
    this.lay(verge, travelled * VERGE_PACE, roadTop - verge.height, NEAR, { isTiled: true });
  }

  private layBoards(travelled: number, colourLevels: ReadonlyMap<number, number>): void {
    const { board } = this.pieces;
    const [panelX, panelY] = RIDE_LAYOUT.panelInBoard;
    const y = RIDE_LAYOUT.roadTop - board.height + RIDE_LAYOUT.boardSink;
    this.boards = [];
    const first = Math.floor((-travelled - 200) / BOARD_SPACING);
    for (let number = first; number * BOARD_SPACING + travelled < this.columns + 20; number++) {
      const x = Math.round(number * BOARD_SPACING + travelled);
      const game = wrap(-number, this.boardPictures.length);
      const picture = this.boardPictures[game];
      if (!picture) continue;
      this.lay(board, x, y, NEAR);
      this.boards.push({ number, x: x + panelX, y: y + panelY, game });
      this.paintPanel(picture, x + panelX, y + panelY, colourLevels.get(number) ?? 0);
    }
  }

  private paintPanel(picture: BoardPicture, panelX: number, panelY: number, colourLevel: number): void {
    const { columns, top, tones, kinds, colours } = this;
    const colourShare = colourLevel / FULL_COLOUR;
    const lastColumn = Math.min(PANEL_WIDTH, columns - panelX);
    for (let row = Math.max(0, -panelY - top); row < PANEL_HEIGHT; row++) {
      const rowStart = (panelY + row + top) * columns + panelX;
      for (let column = Math.max(0, -panelX); column < lastColumn; column++) {
        const from = row * PANEL_WIDTH + column;
        const to = rowStart + column;
        kinds[to] = FAR;
        tones[to] = picture.tones[from]!;
        colours[to] = bayerThreshold(column, row) < colourShare ? picture.colours[from]! : 0;
      }
    }
  }

  private layLamps(travelled: number): void {
    const { columns, light } = this;
    const lampsMoved = travelled * LAMP_PACE;
    light.fill(0);
    for (let i = Math.floor((-lampsMoved - 60) / LAMP_SPACING); i * LAMP_SPACING + lampsMoved < columns + 260; i++) {
      const x = i * LAMP_SPACING + lampsMoved;
      this.lay(this.pieces.lamp, x, RIDE_LAYOUT.lampTop, NEAR);
      for (let column = Math.max(0, Math.floor(x - 170)); column < Math.min(columns, x + 230); column++)
        light[column]! += 1.5 * Math.exp(-(((column - x - 58) / 62) ** 2));
    }
  }

  private layBus(seconds: number): void {
    const { wallFromSeat, riderFromSeat } = RIDE_LAYOUT;
    const { wall, rider } = this.pieces;
    const { light, seatX } = this;
    const isRocking = !reducedMotion.matches && noise(Math.floor(seconds * 5)) > 0.86;
    const rock = isRocking ? 1 : 0;
    this.lay(wall, seatX + wallFromSeat[0], wallFromSeat[1] + rock, NEAR, { isTiled: true, gain: 0.72, light });
    this.lay(rider, seatX + riderFromSeat[0], riderFromSeat[1] + rock, NEAR, {
      gain: 0.9 + 0.1 * noise(Math.floor(seconds * 9)),
      light: light.map((brightness) => brightness * 0.35),
    });
  }

  private lay(
    piece: Piece,
    pieceX: number,
    pieceY: number,
    kind: number,
    { isTiled = false, gain = 1, light = null }: LayOptions = {},
  ): void {
    const { columns, rows, tones, kinds, colours } = this;
    const left = Math.round(pieceX);
    const top = Math.round(pieceY) + this.top;
    const from = isTiled ? 0 : Math.max(0, left);
    const to = isTiled ? columns : Math.min(columns, left + piece.width);
    for (let row = Math.max(0, -top); row < piece.height && top + row < rows; row++) {
      const rowStart = (top + row) * columns;
      for (let x = from; x < to; x++) {
        const inPiece = row * piece.width + (isTiled ? wrap(x - left, piece.width) : x - left);
        if (!piece.mask[inPiece]) continue;
        const tone = piece.tones[inPiece]! * (light ? gain + light[x]! : gain);
        tones[rowStart + x] = tone > 255 ? 255 : tone;
        kinds[rowStart + x] = kind;
        colours[rowStart + x] = 0;
      }
    }
  }

  private showAsDots(): void {
    const { columns, rows, tones, kinds, colours, pixels } = this;
    for (let y = 0; y < rows; y++)
      for (let x = 0, i = y * columns; x < columns; x++, i++) {
        const colour = colours[i]!;
        if (colour) {
          pixels[i] = colour;
          continue;
        }
        const dither = DITHER[(y & 7) * 8 + (x & 7)]!;
        const kind = kinds[i];
        if (kind === RED) {
          pixels[i] = REDS[Math.min(3, ((tones[i]! * 3.4) / 32 + dither / 4) >> 3)]!;
        } else {
          const level = Math.min(8, (tones[i]! + dither) >> 5);
          const grey = kind === NEAR ? NEAR_GREYS[level]! : FAR_GREYS[level]!;
          pixels[i] = 0xff000000 | (grey << 16) | (grey << 8) | grey;
        }
      }
    this.context.putImageData(this.image, 0, 0);
  }
}
