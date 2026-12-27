import { languageChoices } from '../emulator/games/game-languages.ts';
import type { GameEntry } from './catalog-files.ts';

const UNDETERMINED_LANGUAGE = 'und';
const languageNames = new Intl.DisplayNames('en', { type: 'language', fallback: 'none' });
const alternatives = new Intl.ListFormat('en', { type: 'disjunction' });

export const languageName = (code: string): string => languageNames.of(code) ?? 'Another language';

export const pageTitle = (game: Pick<GameEntry, 'title'>): string =>
  `${game.title} · Java phone game, play it in your browser`;

function languagesPhrase(game: GameEntry): string {
  const codes = new Set(languageChoices(game).flatMap((choice) => choice.languages));
  codes.delete(UNDETERMINED_LANGUAGE);
  if (codes.size < 2) return '';
  if (codes.size > 3) return ` in ${codes.size} languages,`;
  return ` in ${alternatives.format([...codes].map(languageName).sort())},`;
}

export function pageDescription(game: GameEntry): string {
  if (game.adult) return `${game.title} is a Java (J2ME) phone game for adults, 18 or older.`;
  const maker = game.maker ? ` by ${game.maker}` : '';
  const screen = game.screen.replace('x', ' × ');
  return `Play ${game.title}${maker}${languagesPhrase(game)} right in your browser, with touch, keys or a controller. A Java (J2ME) game for phones with a ${screen} screen.`;
}

export const isForSearchEngines = (game: GameEntry): boolean => !game.adult && !!game.maker && !!game.still;

export const structuredData = (
  game: GameEntry,
  toUrl: (path: string) => string,
  pageUrl: string,
  pictureUrl: string,
): object => ({
  '@type': 'VideoGame',
  '@id': pageUrl + '#game',
  name: game.title,
  url: pageUrl,
  image: pictureUrl,
  description: pageDescription(game),
  ...(game.maker && { publisher: { '@type': 'Organization', name: game.maker } }),
  gamePlatform: 'Java ME (J2ME)',
  operatingSystem: 'Any',
  applicationCategory: 'GameApplication',
  browserRequirements: 'Needs JavaScript and WebAssembly',
  isAccessibleForFree: true,
  isPartOf: { '@id': toUrl('#site') },
});
