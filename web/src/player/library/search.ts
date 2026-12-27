import MiniSearch from 'minisearch';
import type { Options } from 'minisearch';
import type { CatalogNames } from '../../emulator/games/catalog.ts';
import type { Game } from '../../emulator/games/game.ts';
import { slugify } from '../../emulator/games/game-addresses.ts';
import { preferredLanguage } from '../../emulator/games/game-languages.ts';
import { isNumber } from '../../shared/guards.ts';
import { catalog } from '../games/game-list.ts';

interface NamedGame {
  position: number;
  title: string;
  titlesInAllLanguages?: string;
  maker: string | undefined;
  adult: boolean;
}
export type FoundGame = Game | NamedGame;
export interface MakerCount {
  maker: string;
  gameCount: number;
}
export interface SearchResult {
  makers: MakerCount[];
  games: FoundGame[];
  isInexact: boolean;
}
interface SearchDocument {
  id: number;
  title: string;
  maker: string;
  otherTitles: string;
}
interface ComparableNames {
  title: string;
  maker: string;
  otherTitles: string;
}
interface SearchIndex {
  ownGames: Game[];
  catalogRevision: number;
  games: FoundGame[];
  names: ComparableNames[];
  makers: MakerCount[];
  fuzzy: MiniSearch<SearchDocument>;
}

const WHOLE_NAMES_OF_SERIES = new Map(
  Object.entries({
    gta: 'grand theft auto',
    nfs: 'need for speed',
    pes: 'pro evolution soccer',
    cod: 'call of duty',
    mk: 'mortal kombat',
    sf: 'street fighter',
    pop: 'prince of persia',
    aoe: 'age of empires',
    dbz: 'dragon ball',
    lotr: 'lord of the rings',
    hp: 'harry potter',
    r6: 'rainbow six',
  }),
);
const WORDS_IN_MOST_NAMES = new Set(['the', 'of', 'and', 'for', 'a', 'in', 'to', 'de', 'la']);
const NOT_LETTERS_OR_DIGITS = /[^\p{L}\p{N}]+/u;
const MAKERS_IN_INDEX = 24;
const MAKERS_AMONG_HITS = 2;
const MOST_HITS = 80;
const ENOUGH_LITERAL_HITS = 40;
const MOST_LOOSE_HITS = 12;

const simplify = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’']/g, '');
const wordsOf = (text: string): string[] => simplify(text).match(/\p{L}+|\p{N}+/gu) ?? [];
const wordsAndJoinedPairsOf = (text: string) => {
  const words = wordsOf(text);
  return [...words, ...words.slice(1).map((word, i) => words[i] + word)];
};
const isTelling = (word: string) => !WORDS_IN_MOST_NAMES.has(word);

const FUZZY_SEARCH: Options<SearchDocument> = {
  fields: ['title', 'maker', 'otherTitles'],
  tokenize: wordsAndJoinedPairsOf,
  processTerm: (term) => term,
  searchOptions: {
    tokenize: wordsOf,
    prefix: true,
    fuzzy: (term) => (term.length > 3 && !/\d/.test(term) ? 0.25 : false),
    boost: { title: 3 },
    weights: { fuzzy: 0.4, prefix: 0.7 },
  },
};

let latestIndex: SearchIndex | null = null;

function gamesOfCatalog({ titles, makers, by, also, adult }: CatalogNames): NamedGame[] {
  const adultPositions = new Set(adult);
  return titles.map((englishTitle, position) => {
    const otherTitles = also?.[position];
    return {
      position,
      title: otherTitles?.[preferredLanguage(slugify(englishTitle))] ?? englishTitle,
      ...(otherTitles && { titlesInAllLanguages: [englishTitle, ...Object.values(otherTitles)].join(' ') }),
      maker: makers[by[position] ?? -1] || undefined,
      adult: adultPositions.has(position),
    };
  });
}

function countByMaker(games: FoundGame[]): MakerCount[] {
  const counts = new Map<string, number>();
  for (const { maker } of games) if (maker) counts.set(maker, (counts.get(maker) ?? 0) + 1);
  return [...counts]
    .map(([maker, gameCount]) => ({ maker, gameCount }))
    .sort((a, b) => b.gameCount - a.gameCount || a.maker.localeCompare(b.maker));
}

async function getIndex(ownGames: Game[]): Promise<SearchIndex> {
  const catalogNames = await catalog.loadNames();
  if (latestIndex?.ownGames === ownGames && latestIndex.catalogRevision === catalog.revision) return latestIndex;
  const games: FoundGame[] = [...ownGames, ...gamesOfCatalog(catalogNames)];
  const documents = games.map((game, id) => ({
    id,
    title: game.title,
    maker: game.maker ?? '',
    otherTitles: ('titlesInAllLanguages' in game && game.titlesInAllLanguages) || '',
  }));
  const fuzzy = new MiniSearch(FUZZY_SEARCH);
  fuzzy.addAll(documents);
  latestIndex = {
    ownGames,
    catalogRevision: catalog.revision,
    games,
    names: documents.map(({ title, maker, otherTitles }) => ({
      title: simplify(title),
      maker: simplify(maker),
      otherTitles: simplify(otherTitles),
    })),
    makers: countByMaker(games),
    fuzzy,
  };
  return latestIndex;
}

function rankLiteralHit({ title }: ComparableNames, words: string[], query: string): number {
  if (title === query) return 0;
  const titleWords = title.split(NOT_LETTERS_OR_DIGITS);
  const hasWholeWords = words.every((word) => titleWords.includes(word));
  const startsWithQuery = title.startsWith(query);
  if (hasWholeWords) return startsWithQuery ? 1 : 2;
  if (startsWithQuery) return 3;
  if (titleWords.some((word) => word.startsWith(words[0] ?? ''))) return 4;
  return words.every((word) => title.includes(word)) ? 5 : 6;
}

function findLiterally(names: ComparableNames[], words: string[], query: string): number[] {
  const hasWord = ({ title, maker, otherTitles }: ComparableNames, word: string) =>
    title.includes(word) || maker.includes(word) || otherTitles.includes(word);
  return names
    .flatMap((name, id) =>
      words.every((word) => hasWord(name, word))
        ? { id, rank: rankLiteralHit(name, words, query), length: name.title.length }
        : [],
    )
    .sort((a, b) => a.rank - b.rank || a.length - b.length)
    .map(({ id }) => id);
}

function findFuzzily({ fuzzy, games }: SearchIndex, words: string[], mayBeLoose: boolean): number[] {
  const tellingWords = words.filter(isTelling);
  const query = (tellingWords.length ? tellingWords : words).join(' ');
  const queryLength = query.split(' ').length;
  const boostDocument = (id: number) => {
    const titleLength = wordsOf(games[id]?.title ?? '').filter(isTelling).length;
    return queryLength / Math.max(queryLength, titleLength);
  };
  const strict = fuzzy.search(query, { combineWith: 'AND', boostDocument });
  const results =
    strict.length || !mayBeLoose
      ? strict
      : fuzzy.search(query, { combineWith: 'OR', boostDocument }).slice(0, MOST_LOOSE_HITS);
  return results.flatMap(({ id }) => (isNumber(id) ? id : []));
}

function findMakers(makers: MakerCount[], query: string): MakerCount[] {
  if (query.length < 2) return [];
  return makers
    .filter(({ maker }) => {
      const name = simplify(maker);
      return name.startsWith(query) || name.split(NOT_LETTERS_OR_DIGITS).some((word) => word.startsWith(query));
    })
    .slice(0, MAKERS_AMONG_HITS);
}

export async function searchGames(typed: string, ownGames: Game[]): Promise<SearchResult> {
  const index = await getIndex(ownGames);
  const query = simplify(typed.trim());
  const words = query.split(/\s+/).filter(Boolean);
  if (!words.length) return { makers: index.makers.slice(0, MAKERS_IN_INDEX), games: [], isInexact: false };

  const wholeWords = words.flatMap((word) => WHOLE_NAMES_OF_SERIES.get(word)?.split(' ') ?? word);
  const ids = new Set(findLiterally(index.names, words, query));
  if (wholeWords.length > words.length)
    for (const id of findLiterally(index.names, wholeWords, wholeWords.join(' '))) ids.add(id);
  const hasLiteralHits = ids.size > 0;
  if (ids.size < ENOUGH_LITERAL_HITS && query.length > 2)
    for (const id of findFuzzily(index, wholeWords, !hasLiteralHits)) ids.add(id);

  const makers = findMakers(index.makers, query);
  return {
    makers,
    games: [...ids].slice(0, MOST_HITS).flatMap((id) => index.games[id] ?? []),
    isInexact: !hasLiteralHits && !makers.length,
  };
}
