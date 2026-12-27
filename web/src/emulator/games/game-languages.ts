import { isString, mapOf } from '../../shared/guards.ts';
import { localStore, readItem, writeItem } from '../storage/web-storage.ts';
import type { CatalogEntry, GameEdition } from './game.ts';

export interface LanguageChoice {
  language: string;
  languages: string[];
  file: string;
}

const CHOSEN_LANGUAGES_KEY = 'jasm.languages';
const DEFAULT_LANGUAGE = 'en';

const hasPage = !!globalThis.document;
const readChosenLanguages = () => (hasPage ? readItem(localStore, CHOSEN_LANGUAGES_KEY, mapOf(isString)) : undefined);

let chosenLanguages = readChosenLanguages() ?? {};

export function rememberLanguage(slug: string, language: string): void {
  const withChoicesOfOtherTabs = readChosenLanguages() ?? chosenLanguages;
  chosenLanguages = { ...withChoicesOfOtherTabs, [slug]: language };
  writeItem(localStore, CHOSEN_LANGUAGES_KEY, chosenLanguages);
}

export const preferredLanguage = (slug?: string): string =>
  (slug && chosenLanguages[slug]) || (navigator.language?.split('-')[0]?.toLowerCase() ?? DEFAULT_LANGUAGE);

export function editionFor<S extends string | undefined>(
  { in: editions, slug, ...entry }: CatalogEntry & { slug: S },
  language = preferredLanguage(slug),
): Omit<CatalogEntry, 'in'> & { slug: S } {
  const edition = editions?.[language];
  if (!edition) return { ...entry, slug };
  const { attrs: _attrs, still: _still, speaks: _speaks, asks: _asks, turn: _turn, ...sharedByAllEditions } = entry;
  return { ...sharedByAllEditions, slug, ...edition, title: edition.title ?? entry.title };
}

export function languageChoices({ in: editions = {}, ...entry }: CatalogEntry): LanguageChoice[] {
  const choices: LanguageChoice[] = [];
  const addEdition = ({ file, asks }: GameEdition, languages: string[]) => {
    if (!asks) {
      choices.push(...languages.map((language) => ({ language, languages: [language], file })));
      return;
    }
    const sameFile = choices.find((choice) => choice.file === file);
    if (sameFile) sameFile.languages.push(...languages);
    else choices.push({ language: languages[0] ?? DEFAULT_LANGUAGE, languages: [...languages], file });
  };
  addEdition(entry, entry.speaks ?? [DEFAULT_LANGUAGE]);
  for (const [language, edition] of Object.entries(editions)) addEdition(edition, [language]);
  return choices;
}
