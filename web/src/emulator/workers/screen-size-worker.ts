import { errorMessage } from '../../shared/errors.ts';
import { copyBgraAsRgba } from '../../shared/pixels.ts';
import { detectScreenSizes } from '../discovery/screen-size.ts';
import { captureStills } from '../discovery/screen-stills.ts';
import type { TrialGame } from '../discovery/trial-run.ts';
import { loadCore } from '../machine/machine.ts';
import type { ScreenSizeJob, ScreenSizeResult } from '../messages.ts';

const sendResult = (result: ScreenSizeResult) => postMessage(result);

let game: TrialGame | undefined;

onmessage = async ({ data: job }: MessageEvent<ScreenSizeJob>) => {
  const { id, what } = job;
  try {
    if (job.what === 'game') {
      if (job.core) await loadCore(job.core);
      game = { jar: job.jar, attrs: job.attrs };
      sendResult({ id, what: job.what, ok: job.had ?? detectScreenSizes(game) });
      return;
    }
    if (!game) throw new Error('no game yet');
    const stills = captureStills(game, job.sizes, { at: job.at });
    for (const { pixels } of stills) if (pixels) copyBgraAsRgba(pixels, pixels);
    sendResult({ id, what: job.what, ok: stills });
  } catch (e) {
    sendResult({ id, what, error: errorMessage(e) });
  }
};
