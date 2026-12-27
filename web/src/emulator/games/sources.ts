// Where games come from. There are three places, and none of them is an address somebody typed or
// put into a link: the list that comes with the site, files the visitor added, and a folder on the
// visitor's own disk. A source is `{ id, kind, name, ... }`; the module for its kind has
//
//   list(source)  its games, which the site's list gives in pages instead (`List` in catalog.ts)
//   open(…)       the JAR's bytes
//
// A game of the site's list is played only if it is the very file the list means (`genuine`).
import * as catalog from './catalog.ts';
import * as folder from './folder.ts';
import * as mine from './added-files.ts';
import { address } from './game-addresses.ts';
import { isBuffer } from '../../shared/guards.ts';
import { Trouble } from '../../shared/errors.ts';
import type { FolderSource, Game, MineSource, Source } from './game.ts';

export type { Game, Source };

export async function list(source: FolderSource | MineSource): Promise<(Game & { slug: string })[]> {
  const all: Omit<Game, 'id' | 'source'>[] = source.kind === 'folder' ? await folder.list(source) : await mine.list();
  return address(all).map((g) => ({ ...g, id: `${source.id}/${g.file}`, source }));
}
/** Whether a game is on the visitor's own disk, or here since they added it. */
export const own = (g: Pick<Game, 'source'>): boolean => g.source.kind !== 'catalog';
const bytes = (g: Game, on?: (part: number) => void): Promise<ArrayBuffer> =>
  g.source.kind === 'catalog'
    ? catalog.open(g.source, g, on)
    : g.source.kind === 'folder'
      ? folder.open(g.source, g)
      : mine.open(g);
/** The JAR's bytes; `on` hears how much of them has come, 0 to 1. */
export async function open(game: Game, on?: (part: number) => void): Promise<ArrayBuffer> {
  const jar = await bytes(game, on);
  if (!(await genuine(game, jar)))
    throw new Trouble('other', 'What came is not the file this list means, so it was not opened.');
  return jar;
}
/** A JAR's fingerprint: the first half of its SHA-256, in the letters of base64url. */
export async function sumOf(jar: ArrayBuffer): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', jar), 0, 16);
  return btoa(String.fromCharCode(...d))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}
/** Whether these bytes are the game the list means. The visitor's own files are the visitor's business. */
export const genuine = async (game: Pick<Game, 'source' | 'sum'>, jar: unknown): Promise<boolean> =>
  own(game) || (isBuffer(jar) && !!game.sum && (await sumOf(jar)) === game.sum);

/** What the game's .jad file says, as text: empty when it has none or it cannot be had. */
export async function attrs(game: Pick<Game, 'attrs' | 'paper'>): Promise<string> {
  const a = game.attrs;
  if (a)
    return typeof a === 'string'
      ? a
      : Object.entries(a)
          .map(([k, v]) => `${k}: ${v}\n`)
          .join('');
  if (!game.paper) return '';
  try {
    return await (await game.paper.getFile()).text();
  } catch {
    return '';
  }
}
