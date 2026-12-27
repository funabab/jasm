import { AppError } from '../../shared/errors.ts';
import { isArrayBuffer, isBoolean, isNumber, isString, recordOf } from '../../shared/guards.ts';
import * as store from '../storage/database.ts';
import { isAttributes } from './game.ts';
import type { Game } from './game.ts';

export interface AddedFile {
  file: string;
  title: string;
  size: number;
  added: number;
  maker?: string;
  attrs?: string | Record<string, string>;
  screen?: string;
  sized?: boolean;
}

export const ADDED_JAR_PREFIX = 'mine/';
const RECORD_PREFIX = 'file/';

const isAddedFile = recordOf<AddedFile>(
  { file: isString, title: isString, size: isNumber, added: isNumber },
  {
    maker: isString,
    attrs: (v): v is string | Record<string, string> => isString(v) || isAttributes(v),
    screen: isString,
    sized: isBoolean,
  },
);

const toHex = (bytes: ArrayBuffer) =>
  [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
const fileId = async (jar: ArrayBuffer) => toHex(await crypto.subtle.digest('SHA-1', jar)).slice(0, 16);

const withoutSizeFromFileName = (record: AddedFile): AddedFile =>
  record.sized ? record : { ...record, screen: undefined };

export const findAddedFile = async (jar: ArrayBuffer): Promise<AddedFile | undefined> =>
  store.get('games', RECORD_PREFIX + (await fileId(jar)), isAddedFile);

export const wasAdded = async (jar: ArrayBuffer): Promise<boolean> => !!(await findAddedFile(jar).catch(() => null));

export async function addFile(jar: ArrayBuffer, details: Omit<AddedFile, 'file' | 'size' | 'added'>): Promise<string> {
  const file = await fileId(jar);
  await store.put('jars', ADDED_JAR_PREFIX + file, jar);
  await store.put('games', RECORD_PREFIX + file, { file, size: jar.byteLength, added: Date.now(), ...details });
  return file;
}

export async function listAddedFiles(): Promise<AddedFile[]> {
  const records = await store.getByPrefix('games', RECORD_PREFIX, isAddedFile);
  return records.map(([, record]) => withoutSizeFromFileName(record)).sort((a, b) => b.added - a.added);
}

export async function openAddedFile(game: Game): Promise<ArrayBuffer> {
  const jar = await store.get('jars', ADDED_JAR_PREFIX + game.file, isArrayBuffer);
  if (!jar) throw new AppError('file-missing', 'The browser has cleared this file. Add it again.');
  return jar;
}
