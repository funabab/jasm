import { catalog, titleInitial } from '../games/game-list.ts';
import { isFullyLoaded, libraryGames } from './library-games.ts';
import type { GameList, GameOrPending, ShelfGame } from './library-games.ts';
import type { MapMark, MapSection } from './shelf-map-paths.ts';

export interface ShelfFilter {
  name: string;
  games: GameList;
  ownGames?: ShelfGame[];
  isMaker?: boolean;
}
export interface ShelfPlace {
  id?: string;
  nth?: number;
  title?: string;
  section?: string;
}
interface ShelfSection extends MapSection {
  games: GameList;
}

const RECENT_GAMES_SHOWN = 12;
const MOST_GAMES_WITHOUT_LETTERS = 40;
const MOST_GAMES_WITH_TWO_ENDS = 6;

export const ALL_GAMES = 'All games';
export const OWN_GAMES = 'Added';

export const shelf: {
  sections: ShelfSection[];
  filter: ShelfFilter | null;
  gameCount: number;
  target: number;
  camera: number;
  isHeld: boolean;
  isBehindGame: boolean;
} = {
  sections: [],
  filter: null,
  gameCount: 0,
  target: 0,
  camera: 0,
  isHeld: false,
  isBehindGame: false,
};

export const isRing = (): boolean => shelf.gameCount > MOST_GAMES_WITH_TWO_ENDS;
export const toShelfIndex = (position: number): number =>
  ((position % shelf.gameCount) + shelf.gameCount) % shelf.gameCount;

export function sectionAt(position = shelf.target): ShelfSection | undefined {
  const index = toShelfIndex(position);
  return shelf.sections.find((section) => index >= section.from && index < section.to);
}

export function gameAt(position: number): GameOrPending | null {
  const section = sectionAt(position);
  return section?.games.at(toShelfIndex(position) - section.from) ?? null;
}

export function currentPlace(): ShelfPlace {
  const game = gameAt(shelf.target);
  return { id: game && !game.pending ? game.id : undefined, nth: game?.position, section: sectionAt()?.name };
}

function findInSection({ games, from }: ShelfSection, { id, nth, title }: ShelfPlace): number {
  const k = isFullyLoaded(games)
    ? games.findIndex((game) => game.id === id)
    : (games.indexOf?.({ id: id ?? '', position: nth, title: title ?? '' }) ?? -1);
  return k < 0 ? -1 : from + k;
}

export function findOnShelf(place: ShelfPlace): number {
  for (const section of [...shelf.sections].reverse()) {
    const index = findInSection(section, place);
    if (index >= 0) return index;
  }
  return -1;
}

function indexToStartAt(place: ShelfPlace): number {
  if (!place.id && place.nth === undefined) return 0;
  const preferred = shelf.sections.find((section) => section.name === place.section);
  const index = preferred ? findInSection(preferred, place) : -1;
  return Math.max(0, index >= 0 ? index : findOnShelf(place));
}

function gameMarks(games: GameList, from: number): MapMark[] {
  return Array.from({ length: games.length }, (_, k) => ({ index: from + k, label: games.at(k)?.title }));
}

function letterMarks(games: GameList, from: number): MapMark[] {
  if (games === catalog) return catalog.letters.map(([label, k]) => ({ index: from + k, label }));
  const marks: MapMark[] = [];
  for (const { index, label: title = '' } of gameMarks(games, from)) {
    const label = titleInitial({ title });
    if (marks.at(-1)?.label !== label) marks.push({ index, label });
  }
  return marks;
}

function addSection(name: string, games: GameList, mayHaveLetters = false) {
  if (!games.length) return;
  const from = shelf.gameCount;
  const hasLetters = mayHaveLetters && (games === catalog || games.length > MOST_GAMES_WITHOUT_LETTERS);
  shelf.gameCount += games.length;
  shelf.sections.push({
    name,
    games,
    from,
    to: shelf.gameCount,
    hasLetters,
    marks: hasLetters ? letterMarks(games, from) : gameMarks(games, from),
  });
}

export function arrangeShelf(filter: ShelfFilter | null, place: ShelfPlace): void {
  shelf.filter = filter;
  shelf.sections = [];
  shelf.gameCount = 0;
  if (filter) {
    addSection(OWN_GAMES, filter.ownGames ?? [], true);
    addSection(filter.name, filter.games, true);
  } else {
    addSection('Downloaded', libraryGames.playableOffline);
    addSection('Recent', libraryGames.recent.slice(0, RECENT_GAMES_SHOWN));
    addSection('Popular', libraryGames.popular);
    addSection(OWN_GAMES, libraryGames.own, true);
    addSection(ALL_GAMES, catalog, true);
  }
  shelf.camera = shelf.target = indexToStartAt(place);
}
