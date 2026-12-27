import { AppError, errorName, isOnline } from '../../shared/errors.ts';
import { isAllowedResponseUrl, isAllowedUrl } from './allowed-hosts.ts';
import type { CatalogSource, Game } from './game.ts';

const SILENCE_LIMIT_MS = 20000;
const WITHDRAWN_STATUSES = [401, 403, 404, 410, 451];

const refusal = (status: number) =>
  new AppError(
    WITHDRAWN_STATUSES.includes(status) ? 'withdrawn' : 'archive-unavailable',
    `The Internet Archive answered ${status}.`,
  );

const downloadUrl = (source: CatalogSource, file: string) =>
  file.startsWith('https:') ? file : (source.base ?? '') + file.split('/').map(encodeURIComponent).join('/');

const looksLikeHtml = async (content: Blob) => /^\s*</.test(await content.slice(0, 64).text());

export async function downloadFromArchive(
  source: CatalogSource,
  game: Pick<Game, 'file' | 'sum' | 'size'>,
  onProgress?: (part: number) => void,
): Promise<ArrayBuffer> {
  const url = downloadUrl(source, game.file);
  const expectedSize = game.size;
  if (!game.sum || !expectedSize) throw new AppError('withdrawn', 'This game is no longer on the list.');
  if (!isAllowedUrl(url)) throw new AppError('wrong-file', 'This game is not from a place this site trusts.');

  const aborter = new AbortController();
  let silenceTimer: ReturnType<typeof setTimeout> | undefined;
  const restartSilenceTimer = () => {
    clearTimeout(silenceTimer);
    silenceTimer = setTimeout(() => aborter.abort(), SILENCE_LIMIT_MS);
  };
  let received = 0;
  restartSilenceTimer();
  try {
    const response = await fetch(url, {
      signal: aborter.signal,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
    if (!isAllowedResponseUrl(response.url))
      throw new AppError('wrong-file', 'The Internet Archive sent this request somewhere else.');
    if (!response.ok) throw refusal(response.status);
    if (!response.body) throw new TypeError('an answer without a body');
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      restartSilenceTimer();
      chunks.push(value);
      received += value.length;
      if (received > expectedSize) {
        reader.cancel().catch(() => {});
        break;
      }
      onProgress?.(received / expectedSize);
    }
    const content = new Blob(chunks);
    if (received !== expectedSize && (!received || (await looksLikeHtml(content))))
      throw new AppError('archive-unavailable', 'The Internet Archive sent a page in place of the game.');
    return await content.arrayBuffer();
  } catch (e) {
    if (errorName(e) !== 'AbortError' && !(e instanceof TypeError)) throw e;
    const interruptedKind = received ? 'download-interrupted' : 'archive-unavailable';
    throw new AppError(
      isOnline() ? interruptedKind : 'offline',
      received
        ? `The connection broke after ${received} of ${expectedSize} bytes.`
        : 'Could not reach the Internet Archive.',
      e,
    );
  } finally {
    clearTimeout(silenceTimer);
  }
}
