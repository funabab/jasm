import { OMNISCALE_PASSES } from './omniscale.ts';
import { SCALEFX_PASSES } from './scalefx.ts';
import { LCD_PASSES, PIXELS_PASSES, SMOOTH_PASSES } from './simple-upscalers.ts';
import { SUPER_XBR_PASSES } from './super-xbr.ts';
import type { UpscalerId } from './upscaler-options.ts';
import { XBR_PASSES } from './xbr.ts';

interface PassInputs {
  code: string;
  inputs: Record<string, string>;
  isNeeded?: ((scale: number) => boolean) | undefined;
  uniformData?: Float32Array;
  uniformBuffer?: WebGLBuffer;
}
export interface TexturePass extends PassInputs {
  outputs: string[];
  scale: number;
  needsFloats?: boolean;
}
interface CanvasPass extends PassInputs {
  outputs?: undefined;
}
export type Pass = TexturePass | CanvasPass;

export const UPSCALER_PASSES: Record<Exclude<UpscalerId, 'artcnn'>, Pass[]> & { artcnn?: undefined } = {
  scalefx: SCALEFX_PASSES,
  xbr: XBR_PASSES,
  superxbr: SUPER_XBR_PASSES,
  omniscale: OMNISCALE_PASSES,
  crisp: SMOOTH_PASSES,
  lcd: LCD_PASSES,
  pixels: PIXELS_PASSES,
};
