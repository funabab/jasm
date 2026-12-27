import { copyBgraAsRgba } from '../../shared/pixels.ts';
import type { PictureOptions } from '../messages.ts';
import type { GamePicture, OnUpscalerChange, PictureCanvas, PlainContext } from './game-picture.ts';
import { toUpscalerId } from './upscaler-options.ts';
import type { UpscalerId } from './upscaler-options.ts';

interface Layer {
  canvas: OffscreenCanvas;
  context: OffscreenCanvasRenderingContext2D;
}
interface FrameLayer extends Layer {
  image: ImageData;
}

const LARGEST_WHOLE_SCALE = 8;

function createLayer(width: number, height: number, options?: { alpha: boolean }): Layer {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d', options);
  if (!context) throw new Error('there is no room for another canvas');
  return { canvas, context };
}

export class PlainPicture implements GamePicture {
  upscaler: UpscalerId = 'crisp';
  upscalerMs = 0;
  onDrawn?: () => void;
  private readonly canvas: PictureCanvas;
  private readonly context: PlainContext;
  private readonly onUpscalerChange: OnUpscalerChange | undefined;
  private frame: FrameLayer | null = null;
  private wholeSquares: Layer | null = null;

  constructor(canvas: PictureCanvas, wanted: UpscalerId, onUpscalerChange: OnUpscalerChange | undefined) {
    this.onUpscalerChange = onUpscalerChange;
    this.canvas = canvas;
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('the canvas cannot be drawn on');
    this.context = context;
    this.setOptions({ upscaler: wanted });
  }

  setOptions(options: PictureOptions): void {
    if ('upscaler' in options) {
      this.upscaler = options.upscaler === 'pixels' ? 'pixels' : 'crisp';
      const isWanted = toUpscalerId(options.upscaler) === this.upscaler;
      this.onUpscalerChange?.(this.upscaler, isWanted ? '' : 'cannot');
    }
    this.draw();
  }

  close(): void {}

  resize(width: number, height: number): void {
    this.canvas.width = width;
    this.canvas.height = height;
    this.draw();
  }

  showFrame(bgra: Uint8Array, width: number, height: number): void {
    let { frame } = this;
    if (frame?.image.width !== width || frame.image.height !== height)
      this.frame = frame = { ...createLayer(width, height), image: new ImageData(width, height) };
    copyBgraAsRgba(bgra, frame.image.data);
    frame.context.putImageData(frame.image, 0, 0);
    this.draw();
  }

  draw(): void {
    const { frame, context } = this;
    const { width, height } = this.canvas;
    if (!frame || !width) return;
    const isSmooth = this.upscaler !== 'pixels';
    const wholeScale = Math.ceil(width / frame.canvas.width);
    const scalesInTwoSteps = isSmooth && wholeScale > 1 && wholeScale <= LARGEST_WHOLE_SCALE;
    const source = scalesInTwoSteps ? this.enlarge(frame, wholeScale) : frame.canvas;
    context.imageSmoothingEnabled = isSmooth;
    context.drawImage(source, 0, 0, width, height);
    this.onDrawn?.();
  }

  private enlarge({ canvas }: Layer, scale: number) {
    const width = canvas.width * scale;
    const height = canvas.height * scale;
    let { wholeSquares } = this;
    if (wholeSquares?.canvas.width !== width || wholeSquares.canvas.height !== height) {
      this.wholeSquares = wholeSquares = createLayer(width, height, { alpha: false });
      wholeSquares.context.imageSmoothingEnabled = false;
    }
    wholeSquares.context.drawImage(canvas, 0, 0, width, height);
    return wholeSquares.canvas;
  }
}
