import { errorMessage, errorName } from '../../shared/errors.ts';
import type { HostReply, HostRequest } from '../messages.ts';

interface NamedEntry {
  name: string;
  isDrive: boolean;
  parent: FileSystemDirectoryHandle | null;
  file?: FileSystemFileHandle | undefined;
  folder?: FileSystemDirectoryHandle | undefined;
}

const FileRequest = {
  describe: 20,
  read: 21,
  write: 22,
  create: 23,
  delete: 24,
  list: 25,
  rename: 26,
  truncate: 27,
  measure: 28,
} as const;
const Measure = { freeSpace: 0, totalSpace: 1, folderSize: 2, deepFolderSize: 3 } as const;

const DONE = 0;
const FAILED = -1;
const NOT_FOUND = -2;
const NOTHING_THERE = 0;
const READABLE_WRITABLE_FILE = 13;
const READABLE_WRITABLE_FOLDER = 15;

export const canKeepFiles =
  typeof navigator !== 'undefined' &&
  !!navigator.storage?.getDirectory &&
  typeof FileSystemFileHandle !== 'undefined' &&
  'createSyncAccessHandle' in FileSystemFileHandle.prototype;

function toUint64Bytes(...values: number[]) {
  const view = new DataView(new ArrayBuffer(values.length * 8));
  values.forEach((value, i) => view.setBigUint64(i * 8, BigInt(Math.max(0, Math.floor(value))), true));
  return new Uint8Array(view.buffer);
}

const toBytes = (text: string) => new TextEncoder().encode(text);
const failedWith = (message: string): HostReply => [FAILED, toBytes(message)];
const isMissingEntry = (e: unknown) => ['NotFoundError', 'TypeMismatchError'].includes(errorName(e));
const isRelativeName = (name: string) => name === '.' || name === '..';

const unlessMissing = <T>(entry: Promise<T>): Promise<T | undefined> =>
  entry.catch((e: unknown) => {
    if (isMissingEntry(e)) return undefined;
    throw e;
  });

async function changeFile(file: FileSystemFileHandle, change: (access: FileSystemSyncAccessHandle) => void) {
  const access = await file.createSyncAccessHandle();
  try {
    change(access);
    access.flush();
  } finally {
    access.close();
  }
}

const readFile = async (file: FileSystemFileHandle) => new Uint8Array(await (await file.getFile()).arrayBuffer());

async function folderSize(folder: FileSystemDirectoryHandle, includesSubfolders: boolean): Promise<number> {
  let size = 0;
  for await (const entry of folder.values()) {
    if (entry.kind === 'file') size += (await entry.getFile()).size;
    else if (includesSubfolders) size += await folderSize(entry, true);
  }
  return size;
}

export class GameFiles {
  private readonly drives: Promise<FileSystemDirectoryHandle>;
  private lastRequest: Promise<unknown> = Promise.resolve();

  constructor(folderName: string) {
    this.drives = navigator.storage
      .getDirectory()
      .then((root) => root.getDirectoryHandle('files', { create: true }))
      .then((files) => files.getDirectoryHandle(folderName, { create: true }));
    this.drives.catch(() => {});
  }

  serve(request: HostRequest): Promise<HostReply> {
    const reply = this.lastRequest
      .then(() => this.answer(request))
      .catch((e: unknown): HostReply => [isMissingEntry(e) ? NOT_FOUND : FAILED, toBytes(errorMessage(e))]);
    this.lastRequest = reply;
    return reply;
  }

  private async answer({ what, a, b, name, data }: HostRequest): Promise<HostReply> {
    const entry = await this.find(name);
    if (!entry) return [FAILED];
    switch (what) {
      case FileRequest.describe:
        return describeEntry(entry);
      case FileRequest.read:
        return readEntry(entry);
      case FileRequest.write:
        return writeFile(entry, data ?? new Uint8Array(0), a, !!b);
      case FileRequest.create:
        return createEntry(entry, !!a);
      case FileRequest.delete:
        return deleteEntry(entry);
      case FileRequest.list:
        return listFolder(entry);
      case FileRequest.rename:
        return renameEntry(entry, new TextDecoder().decode(data ?? undefined));
      case FileRequest.truncate:
        if (!entry.file) return [NOT_FOUND];
        await changeFile(entry.file, (access) => access.truncate(Math.max(a, 0)));
        return [DONE];
      case FileRequest.measure:
        return measureSpace(entry, a);
      default:
        return [DONE];
    }
  }

  private async find(path: string): Promise<NamedEntry | null> {
    const parts = path.split('/').filter(Boolean);
    if (parts.some(isRelativeName)) return null;
    parts[0] = parts[0]?.replace(/:$/, '') ?? '';
    const name = parts.pop();
    if (!name) return null;
    const isDrive = !parts.length;
    let parent = await this.drives;
    try {
      for (const [depth, part] of parts.entries()) {
        const isDriveFolder = depth === 0;
        parent = await parent.getDirectoryHandle(part, { create: isDriveFolder });
      }
      if (isDrive) return { name, isDrive, parent, folder: await parent.getDirectoryHandle(name, { create: true }) };
      const file = await unlessMissing(parent.getFileHandle(name));
      const folder = file ? undefined : await unlessMissing(parent.getDirectoryHandle(name));
      return { name, isDrive, parent, file, folder };
    } catch (e) {
      if (!isMissingEntry(e)) throw e;
      return { name, isDrive, parent: null };
    }
  }
}

async function describeEntry({ file, folder }: NamedEntry): Promise<HostReply> {
  if (folder) return [READABLE_WRITABLE_FOLDER, toUint64Bytes(0, 0)];
  if (!file) return [NOTHING_THERE];
  const { size, lastModified } = await file.getFile();
  return [READABLE_WRITABLE_FILE, toUint64Bytes(size, lastModified)];
}

async function readEntry({ file, folder }: NamedEntry): Promise<HostReply> {
  if (folder) return failedWith('Unable to open Stream on directory');
  if (!file) return [NOT_FOUND, toBytes('no such file')];
  return [DONE, await readFile(file)];
}

async function writeFile(
  { name, parent, file, folder }: NamedEntry,
  data: NonNullable<HostRequest['data']>,
  offset: number,
  endsAfterData: boolean,
): Promise<HostReply> {
  if (!parent || folder) return [FAILED];
  await changeFile(file ?? (await parent.getFileHandle(name, { create: true })), (access) => {
    if (access.getSize() < offset) access.truncate(offset);
    if (data.length) access.write(data, { at: offset });
    if (endsAfterData) access.truncate(offset + data.length);
  });
  return [DONE];
}

async function createEntry({ name, parent, file, folder }: NamedEntry, isFolder: boolean): Promise<HostReply> {
  if (!parent) return [NOT_FOUND];
  if (file || folder) return failedWith('File already exists');
  if (isFolder) await parent.getDirectoryHandle(name, { create: true });
  else await parent.getFileHandle(name, { create: true });
  return [DONE];
}

async function deleteEntry({ name, isDrive, parent, file, folder }: NamedEntry): Promise<HostReply> {
  if (isDrive || !parent || (!file && !folder)) return [NOT_FOUND, toBytes('Unable to delete')];
  await parent.removeEntry(name);
  return [DONE];
}

async function listFolder({ folder }: NamedEntry): Promise<HostReply> {
  if (!folder) return failedWith('Not a directory');
  let names = '';
  for await (const entry of folder.values()) names += entry.name + (entry.kind === 'directory' ? '/' : '') + '\n';
  return [DONE, toBytes(names)];
}

async function renameEntry({ name, isDrive, parent, file, folder }: NamedEntry, newName: string): Promise<HostReply> {
  const entry = file ?? folder;
  if (isDrive || !parent || !entry) return [NOT_FOUND, toBytes('Unable to rename')];
  if (!newName || newName.includes('/') || isRelativeName(newName)) return [FAILED];
  const existing =
    (await unlessMissing(parent.getFileHandle(newName))) ?? (await unlessMissing(parent.getDirectoryHandle(newName)));
  if (existing) return failedWith('File already exists');
  if (entry.move) {
    await entry.move(newName);
    return [DONE];
  }
  if (!file) return failedWith('Unable to rename');
  await copyFile(file, await parent.getFileHandle(newName, { create: true }));
  await parent.removeEntry(name);
  return [DONE];
}

async function copyFile(source: FileSystemFileHandle, target: FileSystemFileHandle) {
  const contents = await readFile(source);
  await changeFile(target, (access) => {
    access.truncate(0);
    access.write(contents, { at: 0 });
  });
}

async function measureSpace({ folder }: NamedEntry, what: number): Promise<HostReply> {
  if (what >= Measure.folderSize) {
    const size = folder ? await folderSize(folder, what === Measure.deepFolderSize) : 0;
    return [DONE, toUint64Bytes(size)];
  }
  const { quota = 0, usage = 0 } = await navigator.storage.estimate();
  return [DONE, toUint64Bytes(what === Measure.freeSpace ? quota - usage : quota)];
}
