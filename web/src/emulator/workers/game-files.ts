// A game's files, kept in the browser's private file system (OPFS): the host's side of the
// file asks in core/port.blood. It runs in the worker, the only place a browser lets a file
// be written in place.
import type { Ask, Reply } from '../messages.ts';
import { nameOf, textOf } from '../../shared/errors.ts';

const FAILED = -1;
const ABSENT = -2;
const STAT = 20;
const LOAD = 21;
const SAVE = 22;
const MAKE = 23;
const DROP = 24;
const LIST = 25;
const MOVE = 26;
const CUT = 27;
const ROOM = 28;
export const hasFiles =
  typeof navigator !== 'undefined' &&
  !!navigator.storage?.getDirectory &&
  typeof FileSystemFileHandle !== 'undefined' &&
  'createSyncAccessHandle' in FileSystemFileHandle.prototype;
const u64 = (...v: number[]) => {
  const d = new DataView(new ArrayBuffer(v.length * 8));
  v.forEach((x, i) => d.setBigUint64(i * 8, BigInt(Math.max(0, Math.floor(x))), true));
  return new Uint8Array(d.buffer);
};
const say = (s: string) => new TextEncoder().encode(s);
const missing = (e: unknown) => ['NotFoundError', 'TypeMismatchError'].includes(nameOf(e));
/** What is there, or undefined for what is not. */
const there = <T>(asked: Promise<T>): Promise<T | undefined> =>
  asked.catch((e: unknown) => {
    if (missing(e)) return undefined;
    throw e;
  });
async function write(file: FileSystemFileHandle, f: (h: FileSystemSyncAccessHandle) => void) {
  const h = await file.createSyncAccessHandle();
  try {
    f(h);
    h.flush();
  } finally {
    h.close();
  }
}
async function weigh(dir: FileSystemDirectoryHandle, deep: boolean): Promise<number> {
  let sum = 0;
  for await (const h of dir.values())
    sum += h.kind === 'file' ? (await h.getFile()).size : deep ? await weigh(h, true) : 0;
  return sum;
}

export class Files {
  /** `name` is the folder that holds the drives of one game, or of all games that share it. */
  private readonly top: Promise<FileSystemDirectoryHandle>;
  private turn: Promise<unknown> = Promise.resolve();
  constructor(name: string) {
    this.top = navigator.storage
      .getDirectory()
      .then((d) => d.getDirectoryHandle('files', { create: true }))
      .then((d) => d.getDirectoryHandle(name, { create: true }));
    this.top.catch(() => {}); // refused in a private window of Safari: each ask says so to the game
  }
  /** Answers one ask as `[status, bytes]`. Asks are served one at a time, in the order they came. */
  serve(q: Ask): Promise<Reply> {
    const r = this.turn
      .then(() => this.one(q))
      .catch((e: unknown): Reply => [missing(e) ? ABSENT : FAILED, say(textOf(e))]);
    this.turn = r;
    return r;
  }
  private async one({ what, a, b, name, data }: Ask): Promise<Reply> {
    // `c:/saves/one.dat`: a drive is a folder here, made when it is first named.
    const parts = name.split('/').filter(Boolean);
    if (parts.some((p) => p === '.' || p === '..')) return [FAILED];
    parts[0] = parts[0]?.replace(/:$/, '') ?? '';
    const last = parts.pop();
    if (!last) return [FAILED];
    const drive = !parts.length;
    let parent: FileSystemDirectoryHandle | null = await this.top;
    let file: FileSystemFileHandle | undefined;
    let folder: FileSystemDirectoryHandle | undefined;
    try {
      for (const [i, p] of parts.entries()) parent = await parent.getDirectoryHandle(p, { create: i === 0 });
      if (drive) folder = await parent.getDirectoryHandle(last, { create: true });
      else if (!(file = await there(parent.getFileHandle(last)))) folder = await there(parent.getDirectoryHandle(last));
    } catch (e) {
      if (!missing(e)) throw e;
      parent = null;
    }
    switch (what) {
      case STAT: {
        if (!file) return folder ? [15, u64(0, 0)] : [0];
        const f = await file.getFile();
        return [13, u64(f.size, f.lastModified)];
      }
      case LOAD:
        if (folder) return [FAILED, say('Unable to open Stream on directory')];
        if (!file) return [ABSENT, say('no such file')];
        return [0, new Uint8Array(await (await file.getFile()).arrayBuffer())];
      case SAVE:
        if (!parent || folder) return [FAILED];
        await write(file ?? (await parent.getFileHandle(last, { create: true })), (h) => {
          if (h.getSize() < a) h.truncate(a);
          if (data?.length) h.write(data, { at: a });
          if (b) h.truncate(a + (data?.length ?? 0));
        });
        return [0];
      case MAKE:
        if (!parent) return [ABSENT];
        if (file || folder) return [FAILED, say('File already exists')];
        await (a ? parent.getDirectoryHandle(last, { create: true }) : parent.getFileHandle(last, { create: true }));
        return [0];
      case DROP:
        if (drive || !parent || (!file && !folder)) return [ABSENT, say('Unable to delete')];
        await parent.removeEntry(last); // a folder with something in it stays, as on a phone
        return [0];
      case LIST: {
        if (!folder) return [FAILED, say('Not a directory')];
        let out = '';
        for await (const h of folder.values()) out += h.name + (h.kind === 'directory' ? '/' : '') + '\n';
        return [0, say(out)];
      }
      case MOVE: {
        const to = new TextDecoder().decode(data ?? undefined);
        const h = file ?? folder;
        if (drive || !parent || !h) return [ABSENT, say('Unable to rename')];
        if (!to || to.includes('/') || to === '.' || to === '..') return [FAILED];
        if ((await there(parent.getFileHandle(to))) || (await there(parent.getDirectoryHandle(to))))
          return [FAILED, say('File already exists')];
        if (h.move) {
          await h.move(to);
          return [0];
        }
        // A browser that cannot rename: a file is copied over, a folder stays where it is.
        if (!file) return [FAILED, say('Unable to rename')];
        const all = new Uint8Array(await (await file.getFile()).arrayBuffer());
        await write(await parent.getFileHandle(to, { create: true }), (w) => {
          w.truncate(0);
          w.write(all, { at: 0 });
        });
        await parent.removeEntry(last);
        return [0];
      }
      case CUT:
        if (!file) return [ABSENT];
        await write(file, (h) => h.truncate(Math.max(a, 0)));
        return [0];
      case ROOM: {
        if (a >= 2) return [0, u64(folder ? await weigh(folder, a === 3) : 0)];
        const e = await navigator.storage.estimate();
        const all = e.quota ?? 0;
        return [0, u64(a ? all : all - (e.usage ?? 0))];
      }
      default:
        return [0]; // readable, writable, hidden: a browser's files have no such marks
    }
  }
}
