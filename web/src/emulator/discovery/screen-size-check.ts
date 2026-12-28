import { loadedCore, probeJar } from '../machine/machine.ts';
import { startScreenSizeWorker } from '../files/screen-size-file.ts';
import { emulatorReady } from '../machine/core-file.ts';
import type { ScreenSizeJob, ScreenSizeResult, ScreenSizes, SizePreview } from '../messages.ts';
import type { Pair } from '../player/rotation.ts';
import { DEFAULT_SCREEN, formatSize, parseSize } from './phone-screen-sizes.ts';

export interface ScreenSizeCheck {
  sizes: Promise<ScreenSizes>;
  captureStills(sizes: Pair[], at?: number): Promise<SizePreview[]>;
  close(): void;
}

const ANSWER_TIMEOUT_MS = 10000;
const LIKELY_SCREENS: Pair[] = [DEFAULT_SCREEN, [176, 208], [128, 128]];

function screenNamedByFile(jar: ArrayBuffer): Pair | undefined {
  try {
    return parseSize(probeJar(jar).screen);
  } catch {
    return undefined;
  }
}

function guessScreenSizes(jar: ArrayBuffer): ScreenSizes {
  const named = screenNamedByFile(jar);
  if (!named) return { certainty: 'unsure', sizes: LIKELY_SCREENS };
  const others = LIKELY_SCREENS.filter((size) => formatSize(size) !== formatSize(named));
  return { certainty: 'unsure', sizes: [named, ...others] };
}

export function checkScreenSize(jar: ArrayBuffer, attrs = '', knownSizes?: ScreenSizes): ScreenSizeCheck {
  let worker: Worker | null = null;
  let lastRequestId = 0;
  let isClosed = false;
  const pendingAnswers = new Map<number, (answer: ScreenSizeResult | null) => void>();

  const close = () => {
    isClosed = true;
    worker?.terminate();
    worker = null;
    for (const answer of pendingAnswers.values()) answer(null);
    pendingAnswers.clear();
  };

  const ask = (createJob: (id: number) => ScreenSizeJob) =>
    new Promise<ScreenSizeResult | null>((resolve) => {
      if (!worker) return resolve(null);
      const id = ++lastRequestId;
      const timeout = setTimeout(close, ANSWER_TIMEOUT_MS);
      pendingAnswers.set(id, (answer) => {
        clearTimeout(timeout);
        resolve(answer);
      });
      worker.postMessage(createJob(id));
    });

  const startWorker = async () => {
    await emulatorReady();
    if (isClosed) return;
    worker = startScreenSizeWorker();
    worker.onmessage = ({ data }: MessageEvent<ScreenSizeResult>) => {
      const answer = pendingAnswers.get(data.id);
      pendingAnswers.delete(data.id);
      answer?.(data);
    };
    worker.onerror = close;
  };

  const detectSizes = async () => {
    await startWorker();
    const answer = await ask((id) => ({ id, what: 'game', core: loadedCore(), jar, attrs, had: knownSizes }));
    return answer?.what === 'game' && answer.ok?.sizes.length ? answer.ok : guessScreenSizes(jar);
  };
  const sizes = detectSizes();

  return {
    sizes,
    async captureStills(wantedSizes, at) {
      await sizes.catch(() => null);
      const answer = await ask((id) => ({ id, what: 'shots', sizes: wantedSizes, at }));
      return (answer?.what === 'shots' && answer.ok) || wantedSizes.map((size) => ({ size, pixels: null }));
    },
    close,
  };
}
