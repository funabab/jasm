import type { Bytes } from '../../shared/bytes.ts';
import type { Machine } from '../machine/machine.ts';
import type { PictureOptions, Screenshot } from '../messages.ts';
import { openGamePicture } from '../picture/game-picture.ts';
import type { GamePicture } from '../picture/game-picture.ts';
import type { UpscalerId } from '../picture/upscaler-options.ts';
import { turnedSize, turnPixels } from '../player/rotation.ts';
import type { Turn } from '../player/rotation.ts';
import { sendToPage } from './page-messages.ts';

const MAX_PICTURES_ON_THE_WAY = 2;
const COLOURS_OF_DETAILED_PICTURE = 6;
const COLOUR_SAMPLE_STEP = 7;

export class PictureOutput {
  turn: Turn = '';
  private readonly picture: GamePicture;
  private turnedPixels: Bytes | undefined;
  private picturesOnTheWay = 0;
  private isPictureWaiting = false;
  private hasContent = false;
  private hasDetail = false;

  constructor(pageCanvas: OffscreenCanvas | null, wanted: UpscalerId | undefined) {
    const canvas = pageCanvas ?? new OffscreenCanvas(1, 1);
    this.picture = openGamePicture(canvas, wanted, (upscaler, fallbackReason) =>
      sendToPage('upscaler', { upscaler, fallbackReason }),
    );
    if (!pageCanvas) this.picture.onDrawn = () => this.sendPicture(canvas);
  }

  get upscaler(): UpscalerId | null {
    return this.picture.upscaler;
  }
  get upscalerMs(): number {
    return this.picture.upscalerMs;
  }

  show(pixels: Bytes, { width, height }: Machine): void {
    if (this.turn) pixels = this.turnedPixels = turnPixels(this.turn, pixels, width, height, this.turnedPixels);
    this.picture.showFrame(pixels, ...turnedSize(this.turn, width, height));
  }

  setOptions(options: PictureOptions): void {
    this.picture.setOptions(options);
  }
  resize(width: number, height: number): void {
    this.picture.resize(width, height);
  }

  pictureShown(): void {
    this.picturesOnTheWay--;
    if (this.isPictureWaiting) {
      this.isPictureWaiting = false;
      this.picture.draw();
    }
  }

  screenshot(machine: Machine): Screenshot {
    const pixels = machine.pixels();
    const [width, height] = turnedSize(this.turn, machine.width, machine.height);
    const upright = this.turn ? turnPixels(this.turn, pixels, machine.width, machine.height) : pixels;
    return { pixels: upright, width, height };
  }

  announceContent(pixels: Bytes): void {
    if (this.hasContent && this.hasDetail) return;
    const colours = new Uint32Array(pixels.buffer, pixels.byteOffset, pixels.length >> 2);
    if (!this.hasContent && colours.some((colour) => colour !== colours[0])) {
      this.hasContent = true;
      sendToPage('firstPicture', {});
    }
    if (!this.hasDetail) {
      const found = new Set<number>();
      for (let i = 0; i < colours.length && found.size < COLOURS_OF_DETAILED_PICTURE; i += COLOUR_SAMPLE_STEP)
        found.add(colours[i] ?? 0);
      if (found.size === COLOURS_OF_DETAILED_PICTURE) {
        this.hasDetail = true;
        sendToPage('detailedPicture', {});
      }
    }
  }

  private sendPicture(canvas: OffscreenCanvas) {
    if (this.picturesOnTheWay >= MAX_PICTURES_ON_THE_WAY) {
      this.isPictureWaiting = true;
      return;
    }
    this.picturesOnTheWay++;
    const picture = canvas.transferToImageBitmap();
    sendToPage('showPicture', { picture }, [picture]);
  }
}
