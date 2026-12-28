import { AppError, errorMessage } from '../../../web/src/shared/errors.ts';

let folder: string | null = null;

export function setFilesFolder(address: string | URL): void {
  const { href } = new URL(address, document.baseURI);
  folder = href.endsWith('/') ? href : `${href}/`;
}

export const inFolder = (file: string, bundled: () => string): string => (folder ? folder + file : bundled());

const besideModule = (moduleAddress: string) => moduleAddress.replace(/[^/]*$/, '');

const importAndPassEarlyMessagesOn = (address: string) => `
const early = [];
const keep = (event) => early.push(event);
addEventListener('message', keep);
import(${JSON.stringify(address)}).then(
  () => {
    removeEventListener('message', keep);
    for (const { data, ports } of early) dispatchEvent(new MessageEvent('message', { data, ports }));
  },
  (error) => setTimeout(() => { throw error; }),
);`;

function startElsewhere(address: string): Worker {
  const isSandboxed = globalThis.origin === 'null';
  const code = isSandboxed ? importAndPassEarlyMessagesOn(address) : `import ${JSON.stringify(address)}`;
  const starter = new Blob([code], { type: 'text/javascript' });
  return new Worker(URL.createObjectURL(starter), { type: isSandboxed ? 'classic' : 'module' });
}

const isFromAnotherServer = (address: string) =>
  /^https?:/.test(address) && new URL(address).origin !== globalThis.origin;

export function startBeside(file: string, moduleAddress: string, startBundled: () => Worker): Worker {
  if (isFromAnotherServer(moduleAddress)) return startElsewhere(besideModule(moduleAddress) + file);
  try {
    return startBundled();
  } catch {
    return startElsewhere(besideModule(moduleAddress) + file);
  }
}

export function startWorkerFrom(file: string, moduleAddress: string, startBundled: () => Worker): Worker {
  try {
    if (!folder) return startBeside(`files/${file}`, moduleAddress, startBundled);
    const address = folder + file;
    return startBeside(file, folder, () => new Worker(address, { type: 'module' }));
  } catch (e) {
    throw new AppError('site-file-missing', `${file} was refused: ${errorMessage(e)}`, e);
  }
}
