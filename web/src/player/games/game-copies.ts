import { languageName } from '../../build/game-page.ts';
import { editionFor, languageChoices, preferredLanguage } from '../../emulator/games/game-languages.ts';
import type { LanguageChoice } from '../../emulator/games/game-languages.ts';
import type { CatalogGame, Game } from '../../emulator/games/game.ts';
import type { Turn } from '../../emulator/player/rotation.ts';
import { catalog, catalogGameId } from './game-list.ts';

export interface GameLanguage extends LanguageChoice {
  isCurrent: boolean;
  game: CatalogGame;
}

const EITHER = new Intl.ListFormat('en', { type: 'disjunction' });
export const languageNames = ({ languages }: LanguageChoice): string => EITHER.format(languages.map(languageName));

const isCatalogGame = (game: Game): game is CatalogGame => !!game.whole && !!game.slug && game.position !== undefined;

export async function languagesOf(game: Game): Promise<GameLanguage[]> {
  if (game.source.kind !== 'catalog') return [];
  const listed = isCatalogGame(game) ? game : await catalog.findBySlug(game.slug).catch(() => null);
  if (!listed) return [];
  const choices = languageChoices(listed.whole);
  if (choices.length < 2) return [];
  const ofThisFile = choices.filter((choice) => choice.file === game.file);
  const preferred = preferredLanguage(game.slug);
  const current = ofThisFile.find((choice) => choice.languages.includes(preferred)) ?? ofThisFile[0];
  return choices
    .map((choice) => ({ ...choice, isCurrent: choice === current, game: listed }))
    .sort((a, b) => languageNames(a).localeCompare(languageNames(b)));
}

export function gameInLanguage({ game, language }: GameLanguage): Game & { slug: string } {
  const edition = editionFor({ ...game.whole, slug: game.slug }, language);
  return { ...edition, id: catalogGameId(edition.file), position: game.position, source: game.source };
}

export const switchLanguage = ({ game, language }: GameLanguage): CatalogGame => catalog.setLanguage(game, language);

export function chosenLanguageOf(game: Game): string | undefined {
  const language = game.slug && preferredLanguage(game.slug);
  return language && language !== preferredLanguage() ? language : undefined;
}

export async function uprightTurnOf(game: Game): Promise<Turn> {
  const listed =
    game.source.kind === 'catalog' ? await catalog.findBySlug(game.slug).catch(() => undefined) : undefined;
  return (listed?.file === game.file ? listed : game).turn ?? '';
}
