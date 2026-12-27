import { openGamePicture } from '../../../web/src/emulator/picture/game-picture.ts';
import type { GamePicture, OnUpscalerChange } from '../../../web/src/emulator/picture/game-picture.ts';
import type { UpscalerId } from '../../../web/src/emulator/picture/upscaler-options.ts';
import { readPixels } from './shader-chain.ts';

export interface BgraFrame {
  bgra: Uint8Array;
  width: number;
  height: number;
}
export interface OpenedPicture extends GamePicture {
  canvas: OffscreenCanvas;
  gl: WebGL2RenderingContext;
  drawnFor: string | null;
  isContextLost: boolean;
  textures: Record<string, { width: number; height: number; format: number }>;
  tooSlow: Partial<Record<UpscalerId, { restMs: number; until: number }>>;
  timeDrawing: () => void;
}

const PATIENCE_MS = 5000;

export const pause = (ms: number): Promise<unknown> => new Promise((resolve) => setTimeout(resolve, ms));

export async function until(condition: () => boolean): Promise<boolean> {
  const end = performance.now() + PATIENCE_MS;
  while (performance.now() < end) {
    if (condition()) return true;
    await pause(5);
  }
  return false;
}

const usesWebGl = (picture: GamePicture): picture is OpenedPicture =>
  'gl' in picture && picture.gl instanceof WebGL2RenderingContext;

export function openPicture(
  canvas: OffscreenCanvas,
  upscaler: UpscalerId,
  onUpscalerChange?: OnUpscalerChange,
): OpenedPicture {
  const picture = openGamePicture(canvas, upscaler, onUpscalerChange);
  if (!usesWebGl(picture)) throw new Error('this picture is drawn without WebGL 2');
  return picture;
}

export const show = (picture: GamePicture, { bgra, width, height }: BgraFrame): void =>
  picture.showFrame(bgra, width, height);

export async function openPictureWith(
  upscaler: UpscalerId,
  frame: BgraFrame,
  width: number,
  height: number,
): Promise<OpenedPicture> {
  const picture = openPicture(new OffscreenCanvas(width, height), upscaler);
  show(picture, frame);
  if (await until(() => picture.upscaler === upscaler)) return picture;
  throw new Error(`${upscaler} did not come: ${picture.upscaler}`);
}

export function drawnPixels(picture: OpenedPicture): Uint8Array {
  picture.drawnFor = null;
  picture.draw();
  return readPixels(picture.gl, picture.canvas.width, picture.canvas.height);
}

export function phoneScreenFrame(): BgraFrame {
  const width = 240;
  const height = 320;
  const bgra = new Uint8Array(width * height * 4).map((_, i) => {
    const channel = i % 4;
    const pixel = i >> 2;
    return channel === 3 ? 255 : (((pixel % width) ^ (pixel / width)) * (1 + channel) * 37) & 0xe0;
  });
  return { bgra, width, height };
}
