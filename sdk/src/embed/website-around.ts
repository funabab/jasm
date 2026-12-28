import { JasmError } from '../player/jasm-error.ts';
import { downloadJar } from '../player/jar-source.ts';
import type { JarDownload } from '../types.ts';

const HOW_TO_SEND_ORIGIN =
  'Leave referrerpolicy="no-referrer" away from the iframe, or use <jasm-player> with embed.js.';

export function originOfWebsiteAround(): string {
  const [parent = ''] = location.ancestorOrigins ?? [];
  const address = parent || document.referrer;
  const origin = URL.canParse(address) ? new URL(address).origin : 'null';
  if (origin !== 'null') return origin;
  throw new JasmError('wrong-use', `The frame cannot see which website it is in. ${HOW_TO_SEND_ORIGIN}`);
}

export function addressOnWebsite(path: string, origin: string): URL {
  const address = URL.canParse(path, origin) ? new URL(path, origin) : null;
  if (address?.origin === origin) return address;
  throw new JasmError(
    'wrong-use',
    `An iframe plays only games of the website it is in: ${path} is not on ${origin}. Write a path such as /games/game.jar`,
  );
}

export async function downloadFromWebsite(path: string, download: JarDownload): Promise<ArrayBuffer> {
  const address = addressOnWebsite(path, originOfWebsiteAround());
  try {
    return await downloadJar(address, download, { redirect: 'error', credentials: 'omit' });
  } catch (e) {
    if (!(e instanceof JasmError) || e.code !== 'jar-blocked') throw e;
    throw new JasmError('jar-blocked', `${e.message}\nIt must not redirect to another address either.`, e);
  }
}
