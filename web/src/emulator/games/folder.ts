// A folder on this computer, read in place through the File System Access API. The browser keeps
// the permission; after a restart it may ask again, which takes a click.
import { fromFile } from './game-addresses.ts';
import { Trouble, nameOf } from '../../shared/errors.ts';
import type { FolderSource, Game } from './game.ts';

interface Entry {
  file: string;
  handle: FileSystemFileHandle;
}
/** A game in a folder: its file, and the .jad beside it. */
export interface Found extends Entry {
  title: string;
  size: number;
  paper?: FileSystemFileHandle;
}
/** The browser wants the visitor's leave to read a folder, which only a click can give. */
export class Leave extends Error {}

/** Gives each game the .jad beside it: the same path but for the ending. */
function paired(games: Found[], jads: Entry[]): Found[] {
  const stem = (f: string) => f.toLowerCase().replace(/\.ja[rd]$/, '');
  const by = new Map(jads.map((j) => [stem(j.file), j]));
  for (const g of games) g.paper = by.get(stem(g.file))?.handle;
  return games;
}

export const usable = 'showDirectoryPicker' in globalThis;
export async function pick(): Promise<Omit<FolderSource, 'id'>> {
  if (!window.showDirectoryPicker) throw new Error('This browser cannot open folders.');
  const handle = await window.showDirectoryPicker({ id: 'games', mode: 'read' });
  return { kind: 'folder', name: handle.name, handle };
}
export async function allowed(s: Pick<FolderSource, 'handle'>, ask: boolean): Promise<boolean> {
  const o = { mode: 'read' } as const;
  if ((await s.handle.queryPermission(o)) === 'granted') return true;
  return ask ? (await s.handle.requestPermission(o)) === 'granted' : false;
}
export async function list(s: FolderSource): Promise<Found[]> {
  if (!(await allowed(s, false))) throw new Leave(`The browser needs your permission to read "${s.name}" again.`);
  const jars: Entry[] = [];
  const jads: Entry[] = [];
  async function walk(dir: FileSystemDirectoryHandle, path: string, deep: number) {
    for await (const [name, h] of dir.entries()) {
      if (h.kind === 'directory') {
        if (deep < 6) await walk(h, path + name + '/', deep + 1);
      } else if (/\.jar$/i.test(name)) jars.push({ file: path + name, handle: h });
      else if (/\.jad$/i.test(name)) jads.push({ file: path + name, handle: h });
    }
  }
  try {
    await walk(s.handle, '', 0);
  } catch (e) {
    throw new Error(`"${s.name}" could not be read. It may have been moved, renamed or deleted.`, { cause: e });
  }
  // One file that cannot be read does not take the others with it.
  const all = await Promise.all(
    jars.map((g) =>
      g.handle.getFile().then(
        (f): Found => ({ ...g, ...fromFile(g.file), size: f.size }),
        () => null,
      ),
    ),
  );
  const out = all.filter((g) => g !== null);
  if (!out.length) throw new Error(`"${s.name}" holds no JAR files.`);
  return paired(out, jads);
}
export async function open(s: FolderSource, g: Game): Promise<ArrayBuffer> {
  try {
    if (!g.handle) throw new Error('no file');
    return await (await g.handle.getFile()).arrayBuffer();
  } catch (e) {
    throw new Trouble(
      'lost',
      nameOf(e) === 'NotAllowedError'
        ? `The browser needs your permission to read "${s.name}" again. Give it under Add games.`
        : `The file is no longer in the folder "${s.name}", or cannot be read.`,
      e,
    );
  }
}
