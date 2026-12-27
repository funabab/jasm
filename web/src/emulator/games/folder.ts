import { AppError, errorName } from '../../shared/errors.ts';
import { titleFromPath } from './game-addresses.ts';
import type { FolderSource, Game } from './game.ts';

interface FolderFile {
  file: string;
  handle: FileSystemFileHandle;
}
interface FolderGame extends FolderFile {
  title: string;
  size: number;
  paper?: FileSystemFileHandle;
}

const MAX_FOLDER_DEPTH = 6;

export class FolderPermissionError extends Error {}

export const canOpenFolders = 'showDirectoryPicker' in globalThis;

export async function pickFolder(): Promise<Omit<FolderSource, 'id'>> {
  if (!window.showDirectoryPicker) throw new Error('This browser cannot open folders.');
  const handle = await window.showDirectoryPicker({ id: 'games', mode: 'read' });
  return { kind: 'folder', name: handle.name, handle };
}

export async function hasFolderPermission(
  { handle }: Pick<FolderSource, 'handle'>,
  mayAskVisitor: boolean,
): Promise<boolean> {
  const access = { mode: 'read' } as const;
  if ((await handle.queryPermission(access)) === 'granted') return true;
  return mayAskVisitor && (await handle.requestPermission(access)) === 'granted';
}

async function findGameFiles(
  directory: FileSystemDirectoryHandle,
): Promise<{ jars: FolderFile[]; jads: FolderFile[] }> {
  const jars: FolderFile[] = [];
  const jads: FolderFile[] = [];
  const visit = async (current: FileSystemDirectoryHandle, path: string, depth: number) => {
    for await (const [name, handle] of current.entries()) {
      if (handle.kind === 'directory') {
        if (depth < MAX_FOLDER_DEPTH) await visit(handle, path + name + '/', depth + 1);
      } else if (/\.jar$/i.test(name)) jars.push({ file: path + name, handle });
      else if (/\.jad$/i.test(name)) jads.push({ file: path + name, handle });
    }
  };
  await visit(directory, '', 0);
  return { jars, jads };
}

async function readFolderGame(jar: FolderFile): Promise<FolderGame | null> {
  try {
    const { size } = await jar.handle.getFile();
    return { ...jar, title: titleFromPath(jar.file), size };
  } catch {
    return null;
  }
}

function attachJads(games: FolderGame[], jads: FolderFile[]): FolderGame[] {
  const withoutExtension = (file: string) => file.toLowerCase().replace(/\.ja[rd]$/, '');
  const jadByPath = new Map(jads.map((jad) => [withoutExtension(jad.file), jad.handle]));
  return games.map((game) => ({ ...game, paper: jadByPath.get(withoutExtension(game.file)) }));
}

export async function listFolderGames(source: FolderSource): Promise<FolderGame[]> {
  if (!(await hasFolderPermission(source, false)))
    throw new FolderPermissionError(`The browser needs your permission to read "${source.name}" again.`);
  const { jars, jads } = await findGameFiles(source.handle).catch((cause: unknown) => {
    throw new Error(`"${source.name}" could not be read. It may have been moved, renamed or deleted.`, { cause });
  });
  const readable = (await Promise.all(jars.map(readFolderGame))).filter((game) => game !== null);
  if (!readable.length) throw new Error(`"${source.name}" holds no JAR files.`);
  return attachJads(readable, jads);
}

export async function openFolderGame(source: FolderSource, game: Game): Promise<ArrayBuffer> {
  try {
    if (!game.handle) throw new Error('no file');
    return await (await game.handle.getFile()).arrayBuffer();
  } catch (e) {
    throw new AppError(
      'file-missing',
      errorName(e) === 'NotAllowedError'
        ? `The browser needs your permission to read "${source.name}" again. Give it under Add games.`
        : `The file is no longer in the folder "${source.name}", or cannot be read.`,
      e,
    );
  }
}
