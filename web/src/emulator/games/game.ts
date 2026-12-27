// What a game is, wherever it comes from, and how one that was kept is known again.
import type { Opening } from '../discovery/game-opening.ts';
import type { Turn } from '../player/rotation.ts';
import { isFlag, isNumber, isRecord, isText, isTexts, mapOf, oneOf, recordOf } from '../../shared/guards.ts';
import type { Is } from '../../shared/guards.ts';

/** The site's own list. `base` is what the names of its files begin with. */
export interface CatalogSource {
  kind: 'catalog';
  id: string;
  name: string;
  base?: string;
  fixed?: boolean;
}
/** A folder on the visitor's disk. */
export interface FolderSource {
  kind: 'folder';
  id: string;
  name: string;
  handle: FileSystemDirectoryHandle;
  fixed?: boolean;
}
/** The files the visitor added. */
export interface MineSource {
  kind: 'mine';
  id: string;
  name: string;
  fixed?: boolean;
}
export type Source = CatalogSource | FolderSource | MineSource;

/** A file of a game, as the list has it; catalog.ts says what the fields are. */
export interface Release {
  title?: string;
  file: string;
  size?: number;
  sum?: string;
  screen?: string;
  still?: string;
  speaks?: string[];
  asks?: boolean;
  attrs?: Record<string, string>;
  turn?: Turn;
}
/** A line of the list: a game with its files in all languages. */
export interface Line extends Release {
  title: string;
  maker?: string;
  adult?: boolean;
  in?: Record<string, Release>;
}
/** One with its address. */
export interface Listed extends Line {
  slug: string;
}

/** A game that can be opened. */
export interface Game {
  id: string;
  title: string;
  file: string;
  source: Source;
  maker?: string;
  size?: number;
  sum?: string;
  screen?: string;
  still?: string;
  turn?: Turn;
  adult?: boolean;
  /** Its address, for one of the list. */
  slug?: string;
  /** What its .jad file says, as text or taken apart. */
  attrs?: string | Record<string, string>;
  speaks?: string[];
  asks?: boolean;
  /** Its place in the list, and its line there. */
  nth?: number;
  whole?: Listed;
  /** The file and its .jad, for one in a folder of the visitor's. */
  handle?: FileSystemFileHandle;
  paper?: FileSystemFileHandle;
  /** For one that was added: when, and whether its screen was found by asking the game. */
  added?: number;
  sized?: boolean;
  /** For the games of the landing page: the way into play, and whether they know the digits only. */
  opening?: Opening;
  digits?: boolean;
  pending?: undefined;
}
/** One of the site's list, as `List` gives it. */
export interface ListGame extends Game {
  slug: string;
  nth: number;
  whole: Listed;
}
/** The place of a game in the list whose page has not come yet. */
export interface Pending {
  pending: true;
  nth: number;
  title?: string;
  maker?: string;
  adult?: boolean;
}

export const isTurn = oneOf<Turn>('', 'ccw', 'cw');
export const isAttrs = mapOf(isText);
const release = {
  size: isNumber,
  sum: isText,
  screen: isText,
  still: isText,
  speaks: isTexts,
  asks: isFlag,
  attrs: isAttrs,
  turn: isTurn,
};
export const isRelease = recordOf<Release>({ file: isText }, { ...release, title: isText });
export const isListed = recordOf<Listed>(
  { title: isText, file: isText, slug: isText },
  { ...release, maker: isText, adult: isFlag, in: mapOf(isRelease) },
);

const isFile = (v: unknown): v is FileSystemFileHandle =>
  typeof FileSystemFileHandle !== 'undefined' && v instanceof FileSystemFileHandle;
const isFolder = (v: unknown): v is FileSystemDirectoryHandle =>
  typeof FileSystemDirectoryHandle !== 'undefined' && v instanceof FileSystemDirectoryHandle;
export const isFolderSource = (v: unknown): v is FolderSource =>
  isRecord(v) && v.kind === 'folder' && isText(v.id) && isText(v.name) && isFolder(v.handle);
export const isSource = (v: unknown): v is Source =>
  isFolderSource(v) || (isRecord(v) && (v.kind === 'catalog' || v.kind === 'mine') && isText(v.id));

/** What is kept of a game beside its file, enough to open it again without the list. */
export type Kept = Omit<Game, 'opening' | 'digits' | 'pending' | 'nth'>;
export function keptOf(g: Game): Kept {
  const { id, title, maker, size, sum, screen, turn, file, slug, source, attrs, still, adult, handle, paper } = g;
  return {
    id,
    title,
    maker,
    size,
    sum,
    screen,
    ...(turn && { turn }),
    file,
    slug,
    source,
    ...(handle && { handle, paper }),
    attrs,
    ...(still !== undefined && { still }),
    ...(adult && { adult }),
  };
}
/** One that was played here: when last, for how many seconds in all, and a picture of where it was left. */
export interface Seen extends Kept {
  last: number;
  secs?: number;
  thumb?: Blob;
}
const needs = { id: isText, title: isText, file: isText, source: isSource };
const may = {
  ...release,
  attrs: (v: unknown): v is string | Record<string, string> => isText(v) || isAttrs(v),
  maker: isText,
  adult: isFlag,
  slug: isText,
  handle: isFile,
  paper: isFile,
  added: isNumber,
  sized: isFlag,
  whole: isListed,
};
export const isKept: Is<Kept> = recordOf<Kept>(needs, may);
export const isSeen: Is<Seen> = recordOf<Seen>(
  { ...needs, last: isNumber },
  { ...may, secs: isNumber, thumb: (v): v is Blob => v instanceof Blob },
);
