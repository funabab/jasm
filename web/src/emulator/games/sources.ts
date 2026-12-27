import { AppError } from '../../shared/errors.ts';
import { isArrayBuffer } from '../../shared/guards.ts';
import * as addedFiles from './added-files.ts';
import { downloadFromArchive } from './archive-download.ts';
import * as folder from './folder.ts';
import { assignSlugs } from './game-addresses.ts';
import type { AddedFilesSource, FolderSource, Game } from './game.ts';

const FINGERPRINT_BYTES = 16;

export async function listGames(source: FolderSource | AddedFilesSource): Promise<(Game & { slug: string })[]> {
  const files: Omit<Game, 'id' | 'source'>[] =
    source.kind === 'folder' ? await folder.listFolderGames(source) : await addedFiles.listAddedFiles();
  return assignSlugs(files).map((game) => ({ ...game, id: `${source.id}/${game.file}`, source }));
}

export const isOwnFile = (game: Pick<Game, 'source'>): boolean => game.source.kind !== 'catalog';

function readJar(game: Game, onProgress?: (part: number) => void): Promise<ArrayBuffer> {
  switch (game.source.kind) {
    case 'catalog':
      return downloadFromArchive(game.source, game, onProgress);
    case 'folder':
      return folder.openFolderGame(game.source, game);
    case 'mine':
      return addedFiles.openAddedFile(game);
  }
}

export async function openGame(game: Game, onProgress?: (part: number) => void): Promise<ArrayBuffer> {
  const jar = await readJar(game, onProgress);
  if (!(await isGenuine(game, jar)))
    throw new AppError('wrong-file', 'What came is not the file this list means, so it was not opened.');
  return jar;
}

export async function fingerprint(jar: ArrayBuffer): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', jar), 0, FINGERPRINT_BYTES);
  const base64 = btoa(String.fromCharCode(...digest));
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export const isGenuine = async (game: Pick<Game, 'source' | 'sum'>, jar: unknown): Promise<boolean> =>
  isOwnFile(game) || (isArrayBuffer(jar) && !!game.sum && (await fingerprint(jar)) === game.sum);

export async function readAttributes({ attrs, paper: jad }: Pick<Game, 'attrs' | 'paper'>): Promise<string> {
  if (attrs) return typeof attrs === 'string' ? attrs : formatAttributes(attrs);
  if (!jad) return '';
  try {
    return await (await jad.getFile()).text();
  } catch {
    return '';
  }
}

export const formatAttributes = (attributes: Record<string, string>): string =>
  Object.entries(attributes)
    .map(([name, value]) => `${name}: ${value}\n`)
    .join('');
