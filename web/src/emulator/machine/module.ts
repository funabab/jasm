// The emulator's file, for the page: fetched and compiled once, whoever asks first.
import { load, loaded } from './machine.ts';
import { part, Trouble } from '../../shared/errors.ts';
export const CORE = new URL('../../../bin/jasm.wasm', import.meta.url).href;
let coming: Promise<void> | null = null;
/** Resolves when games can be opened. After a failure the next one to ask tries again. */
export function ready(): Promise<void> {
  if (loaded()) return Promise.resolve();
  if (typeof WebAssembly === 'undefined') return Promise.reject(new Trouble('old'));
  return (coming ??= load(part(CORE))
    .catch((e) => {
      throw e instanceof Trouble ? e : new Trouble('part', 'the emulator did not compile', e);
    })
    .finally(() => {
      coming = null;
    }));
}
let build: Promise<string> | null = null;
/** Which build this is, a few digits: a saved moment opens only in the one it was saved by. */
export const buildId = (): Promise<string> =>
  (build ??= part(CORE)
    .then((r) => r.arrayBuffer())
    .then((b) => crypto.subtle.digest('SHA-1', b))
    .then((d) => [...new Uint8Array(d, 0, 6)].map((x) => x.toString(16).padStart(2, '0')).join(''))
    .catch((e) => {
      build = null;
      throw e instanceof Trouble ? e : new Trouble('part', 'the emulator did not come', e);
    }));
