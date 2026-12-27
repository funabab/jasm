// Files dropped on the page or picked one by one. Their bytes live in this browser.
import * as store from '../storage/database.ts';
import { Trouble } from '../../shared/errors.ts';
import { isBuffer, isFlag, isNumber, isText, recordOf } from '../../shared/guards.ts';
import { isAttrs } from './game.ts';
import type { Game } from './game.ts';

/** What is kept of an added file. */
export interface Added {
  file: string;
  title: string;
  size: number;
  added: number;
  maker?: string;
  attrs?: string | Record<string, string>;
  screen?: string;
  /** Whether the game was asked for its screen. */
  sized?: boolean;
}
const isAdded = recordOf<Added>(
  { file: isText, title: isText, size: isNumber, added: isNumber },
  {
    maker: isText,
    attrs: (v): v is string | Record<string, string> => isText(v) || isAttrs(v),
    screen: isText,
    sized: isFlag,
  },
);

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const print = async (bytes: ArrayBuffer) => hex(await crypto.subtle.digest('SHA-1', bytes)).slice(0, 16);
/** Whether this very file was added before. */
export const had = async (bytes: ArrayBuffer): Promise<boolean> => !!(await facts(bytes).catch(() => null));
export async function add(bytes: ArrayBuffer, facts: Omit<Added, 'file' | 'size' | 'added'>): Promise<string> {
  const file = await print(bytes);
  await store.put('jars', 'mine/' + file, bytes);
  await store.put('games', 'file/' + file, { file, size: bytes.byteLength, added: Date.now(), ...facts });
  return file;
}
/** What is kept of this very file, or undefined. */
export const facts = async (bytes: ArrayBuffer): Promise<Added | undefined> =>
  store.get('games', 'file/' + (await print(bytes)), isAdded);
// A size without `sized` came from the file's name, as older versions had it: the game is asked instead.
export async function list(): Promise<Added[]> {
  return (await store.under('games', 'file/', isAdded))
    .map(([, g]) => (g.sized ? g : { ...g, screen: undefined }))
    .sort((a, b) => b.added - a.added);
}
export async function open(g: Game): Promise<ArrayBuffer> {
  const b = await store.get('jars', 'mine/' + g.file, isBuffer);
  if (!b) throw new Trouble('lost', 'The browser has cleared this file. Add it again.');
  return b;
}
export async function remove(file: string): Promise<void> {
  await store.del('jars', 'mine/' + file);
  await store.del('games', 'file/' + file);
}
