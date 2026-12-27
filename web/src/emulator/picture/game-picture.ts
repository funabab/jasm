import type { FallbackReason, PictureOptions } from '../messages.ts';
import { PlainPicture } from './plain-picture.ts';
import { toUpscalerId } from './upscaler-options.ts';
import type { UpscalerId } from './upscaler-options.ts';
import { WebGlPicture } from './webgl-picture.ts';

export interface GamePicture {
  upscaler: UpscalerId | null;
  upscalerMs: number;
  onDrawn?: () => void;
  showFrame(bgra: Uint8Array, width: number, height: number): void;
  draw(): void;
  resize(width: number, height: number): void;
  setOptions(options: PictureOptions): void;
  close(): void;
}

export type OnUpscalerChange = (upscaler: UpscalerId, reason: FallbackReason) => void;

export interface PictureCanvas {
  width: number;
  height: number;
  getContext(kind: 'webgl2', options: WebGLContextAttributes): WebGL2RenderingContext | null;
  getContext(kind: '2d', options: { alpha: boolean }): PlainContext | null;
  addEventListener(kind: string, listener: (e: Event) => void): void;
}

export type PlainContext = Pick<OffscreenCanvasRenderingContext2D, 'drawImage' | 'imageSmoothingEnabled'>;

export function openGamePicture(
  canvas: PictureCanvas,
  wanted: UpscalerId | undefined,
  onUpscalerChange?: OnUpscalerChange,
): GamePicture {
  const upscaler = toUpscalerId(wanted);
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    powerPreference: upscaler === 'artcnn' ? 'high-performance' : 'low-power',
  });
  return gl
    ? new WebGlPicture(canvas, gl, upscaler, onUpscalerChange)
    : new PlainPicture(canvas, upscaler, onUpscalerChange);
}
