import type { UpscalerId } from '../../../web/src/emulator/picture/upscaler-options.ts';
import { drawnPixels, openPictureWith } from './opened-picture.ts';
import type { BgraFrame } from './opened-picture.ts';
import { drawWithShaders, mustHave } from './shader-chain.ts';
import type { RgbaFrame, ShaderPass } from './shader-chain.ts';

export interface Difference {
  largest: number;
  shareOfVisible: number;
  glError: number;
}

const VISIBLE_DIFFERENCE = 8;
const LARGEST_DIVISOR = 59;

async function loadFrame(url: string): Promise<BgraFrame & RgbaFrame> {
  const image = await (await fetch(url)).blob();
  const bitmap = await createImageBitmap(image, { colorSpaceConversion: 'none' });
  const { width, height } = bitmap;
  const context = mustHave(new OffscreenCanvas(width, height).getContext('2d'), 'a canvas');
  context.drawImage(bitmap, 0, 0);
  const rgba = new Uint8Array(context.getImageData(0, 0, width, height).data.buffer);
  const bgra = rgba.map((value, i) => {
    const channel = i % 4;
    if (channel === 3) return 255;
    return channel === 1 ? value : (rgba[i + 2 - 2 * channel] ?? 0);
  });
  return { rgba, bgra, width, height };
}

function hasSmallDivisor(size: number): boolean {
  for (let divisor = 2; divisor <= LARGEST_DIVISOR; divisor++) if (size % divisor === 0) return true;
  return false;
}

function sizeWithoutTies(size: number, scale: number): number {
  let scaled = Math.round(size * scale);
  if (!Number.isInteger(scale)) while (hasSmallDivisor(scaled)) scaled++;
  return scaled;
}

export async function compareWithAuthor(
  upscaler: UpscalerId,
  pictureUrl: string,
  scale: number,
  passes: ShaderPass[],
): Promise<Difference> {
  const frame = await loadFrame(pictureUrl);
  const width = sizeWithoutTies(frame.width, scale);
  const height = sizeWithoutTies(frame.height, scale);
  const picture = await openPictureWith(upscaler, frame, width, height);
  const ours = drawnPixels(picture);
  const glError = picture.gl.getError();
  picture.close();
  const theirs = drawWithShaders(frame, width, height, passes);
  let largest = 0;
  let visible = 0;
  for (const [i, value] of ours.entries()) {
    if (i % 4 === 3) continue;
    const difference = Math.abs(value - (theirs[i] ?? 0));
    largest = Math.max(largest, difference);
    if (difference > VISIBLE_DIFFERENCE) visible++;
  }
  return { largest, shareOfVisible: visible / (ours.length * 0.75), glError };
}
