import { AppError } from '../../shared/errors.ts';
import { fetchSiteFile } from '../../shared/site-files.ts';
import { loadCore, loadedCore } from './machine.ts';

export const CORE_URL = new URL('../../../bin/jasm.wasm', import.meta.url).href;
const BUILD_ID_BYTES = 6;

let loading: Promise<void> | null = null;
let buildIdPromise: Promise<string> | null = null;

const asAppError = (error: unknown, message: string) =>
  error instanceof AppError ? error : new AppError('site-file-missing', message, error);

export function emulatorReady(): Promise<void> {
  if (loadedCore()) return Promise.resolve();
  if (typeof WebAssembly === 'undefined') return Promise.reject(new AppError('browser-too-old'));
  loading ??= loadCore(fetchSiteFile(CORE_URL))
    .catch((error: unknown) => {
      throw asAppError(error, 'the emulator did not compile');
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

export function buildId(): Promise<string> {
  buildIdPromise ??= computeBuildId().catch((error: unknown) => {
    buildIdPromise = null;
    throw asAppError(error, 'the emulator did not come');
  });
  return buildIdPromise;
}

async function computeBuildId(): Promise<string> {
  const response = await fetchSiteFile(CORE_URL);
  const digest = await crypto.subtle.digest('SHA-1', await response.arrayBuffer());
  const bytes = [...new Uint8Array(digest, 0, BUILD_ID_BYTES)];
  return bytes.map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
