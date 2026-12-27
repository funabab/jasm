import type { Opening } from '../discovery/game-opening.ts';
import type { Turn } from '../player/rotation.ts';
import {
  isBlob,
  isBoolean,
  isNumber,
  isRecord,
  isString,
  isStringList,
  mapOf,
  oneOf,
  recordOf,
} from '../../shared/guards.ts';
import type { Guard } from '../../shared/guards.ts';

export interface CatalogSource {
  kind: 'catalog';
  id: string;
  name: string;
  base?: string;
  fixed?: boolean;
}
export interface FolderSource {
  kind: 'folder';
  id: string;
  name: string;
  handle: FileSystemDirectoryHandle;
  fixed?: boolean;
}
export interface AddedFilesSource {
  kind: 'mine';
  id: string;
  name: string;
  fixed?: boolean;
}
export type Source = CatalogSource | FolderSource | AddedFilesSource;

export interface GameEdition {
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
export interface CatalogEntry extends GameEdition {
  title: string;
  maker?: string;
  adult?: boolean;
  in?: Record<string, GameEdition>;
}
export interface PublishedEntry extends CatalogEntry {
  slug: string;
}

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
  slug?: string;
  attrs?: string | Record<string, string>;
  speaks?: string[];
  asks?: boolean;
  position?: number;
  whole?: PublishedEntry;
  handle?: FileSystemFileHandle;
  paper?: FileSystemFileHandle;
  added?: number;
  sized?: boolean;
  opening?: Opening;
  digits?: boolean;
  pending?: undefined;
}
export interface CatalogGame extends Game {
  slug: string;
  position: number;
  whole: PublishedEntry;
}
export interface PendingGame {
  pending: true;
  position: number;
  title?: string;
  maker?: string;
  adult?: boolean;
}

export type StoredGame = Omit<Game, 'opening' | 'digits' | 'pending' | 'position'>;
export interface PlayedGame extends StoredGame {
  last: number;
  secs?: number;
  thumb?: Blob;
}

export const isTurn = oneOf<Turn>('', 'ccw', 'cw');
export const isAttributes = mapOf(isString);

const optionalEditionFields = {
  size: isNumber,
  sum: isString,
  screen: isString,
  still: isString,
  speaks: isStringList,
  asks: isBoolean,
  attrs: isAttributes,
  turn: isTurn,
};
export const isGameEdition = recordOf<GameEdition>({ file: isString }, { ...optionalEditionFields, title: isString });
export const isPublishedEntry = recordOf<PublishedEntry>(
  { title: isString, file: isString, slug: isString },
  { ...optionalEditionFields, maker: isString, adult: isBoolean, in: mapOf(isGameEdition) },
);

const isFileHandle = (v: unknown): v is FileSystemFileHandle =>
  typeof FileSystemFileHandle !== 'undefined' && v instanceof FileSystemFileHandle;
const isDirectoryHandle = (v: unknown): v is FileSystemDirectoryHandle =>
  typeof FileSystemDirectoryHandle !== 'undefined' && v instanceof FileSystemDirectoryHandle;
export const isFolderSource = (v: unknown): v is FolderSource =>
  isRecord(v) && v.kind === 'folder' && isString(v.id) && isString(v.name) && isDirectoryHandle(v.handle);
const isSource = (v: unknown): v is Source =>
  isFolderSource(v) || (isRecord(v) && (v.kind === 'catalog' || v.kind === 'mine') && isString(v.id));

const requiredGameFields = { id: isString, title: isString, file: isString, source: isSource };
const optionalGameFields = {
  ...optionalEditionFields,
  attrs: (v: unknown): v is string | Record<string, string> => isString(v) || isAttributes(v),
  maker: isString,
  adult: isBoolean,
  slug: isString,
  handle: isFileHandle,
  paper: isFileHandle,
  added: isNumber,
  sized: isBoolean,
  whole: isPublishedEntry,
};
export const isStoredGame: Guard<StoredGame> = recordOf<StoredGame>(requiredGameFields, optionalGameFields);
export const isPlayedGame: Guard<PlayedGame> = recordOf<PlayedGame>(
  { ...requiredGameFields, last: isNumber },
  { ...optionalGameFields, secs: isNumber, thumb: isBlob },
);

export function toStoredGame(game: Game): StoredGame {
  const { id, title, maker, size, sum, screen, turn, file, slug, source, attrs, still, adult, handle, paper } = game;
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
