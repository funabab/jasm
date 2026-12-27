import type { UpscalerId } from '../../../web/src/emulator/picture/upscaler-options.ts';
import { openPictureWith, phoneScreenFrame, show } from './opened-picture.ts';
import { mustHave } from './shader-chain.ts';

const FRAMES_TO_WARM_UP = 10;
const MEASURED_FRAMES = 30;

export async function measureCost(upscaler: UpscalerId): Promise<{ ms: number; megabytes: number }> {
  const frame = phoneScreenFrame();
  const picture = await openPictureWith(upscaler, frame, 1080, 1440);
  const { gl } = picture;
  const onePixel = new Uint8Array(4);
  const timesMs: number[] = [];
  picture.timeDrawing = () => {};
  for (let i = 0; i < FRAMES_TO_WARM_UP + MEASURED_FRAMES; i++) {
    const start = performance.now();
    show(picture, frame);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, onePixel);
    if (i >= FRAMES_TO_WARM_UP) timesMs.push(performance.now() - start);
  }
  const bytes = Object.values(picture.textures).reduce(
    (sum, { width, height, format }) => sum + width * height * (format === gl.RGBA16F ? 8 : 4),
    0,
  );
  picture.close();
  timesMs.sort((a, b) => a - b);
  return { ms: mustHave(timesMs[MEASURED_FRAMES / 2], 'a time'), megabytes: bytes / 1048576 };
}
