import type { Bytes } from '../../shared/bytes.ts';
import { errorMessage } from '../../shared/errors.ts';
import { copyBgraAsRgba } from '../../shared/pixels.ts';
import { loadCore } from '../machine/machine.ts';
import type { PreviewJob, PreviewResult } from '../messages.ts';
import { turnedSize, turnPixels } from '../player/rotation.ts';
import { searchPreview } from './preview-search.ts';

const sendResult = (result: PreviewResult) => postMessage(result);

function toPng(bgra: Bytes, { width, height, turn = '' }: PreviewJob): Promise<Blob> {
  copyBgraAsRgba(bgra, bgra);
  const size = turnedSize(turn, width, height);
  const upright = turn ? turnPixels(turn, bgra, width, height) : bgra;
  const canvas = new OffscreenCanvas(...size);
  const image = new ImageData(new Uint8ClampedArray(upright.buffer), ...size);
  canvas.getContext('2d')?.putImageData(image, 0, 0);
  return canvas.convertToBlob({ type: 'image/png' });
}

onmessage = async ({ data: job }: MessageEvent<PreviewJob>) => {
  try {
    if (job.core) await loadCore(job.core);
    const { best, log, searchMs, openMs, gameMs, fault } = searchPreview(job);
    sendResult({
      moment: best && { kind: best.kind, until: best.until, keys: best.keys, rate: +best.rate.toFixed(3) },
      picture: best && (await toPng(best.picture, job)),
      log,
      searchMs,
      openMs,
      gameMs,
      fault,
    });
  } catch (e) {
    sendResult({ error: errorMessage(e) });
  }
};
