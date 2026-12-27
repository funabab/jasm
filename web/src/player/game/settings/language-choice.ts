import { languageName } from '../../../build/game-page.ts';
import { preferredLanguage } from '../../../emulator/games/game-languages.ts';
import { h } from '../../../shared/elements.ts';
import type { Child } from '../../../shared/elements.ts';
import { chosenLanguageOf, languageNames } from '../../games/game-copies.ts';
import type { GameLanguage } from '../../games/game-copies.ts';
import { state } from '../game-state.ts';
import { changeLanguage } from './language-change.ts';
import { settingButton } from './setting-controls.ts';

const ALL_OF = new Intl.ListFormat('en');
const MAX_NAMES_IN_LIST = 3;

const shortLanguageNames = (language: GameLanguage) => {
  const [first = '', ...others] = language.languages;
  return language.languages.length <= MAX_NAMES_IN_LIST
    ? languageNames(language)
    : `${languageName(first)} and ${others.length} more`;
};

function describeLanguage(language: GameLanguage, current: GameLanguage): string {
  if (language.languages.length > 1)
    return `This copy is in ${ALL_OF.format(language.languages.map(languageName))}. Choose in the game, at its start or in its options.`;
  if (language !== current)
    return language.file === current.file
      ? 'The game starts again.'
      : 'This is another copy of the game, with saves of its own.';
  if (state.game && chosenLanguageOf(state.game)) return 'You chose this for the game.';
  return language.languages.includes(preferredLanguage())
    ? 'Chosen to match your browser.'
    : 'There is no copy in your browser’s language.';
}

export function languageChoice(): Child[] {
  const { languages } = state;
  const current = languages.find((language) => language.isCurrent);
  if (!current) return [];
  const selected = () => languages.find((language) => language.language === list.value);
  const useButton: HTMLButtonElement = settingButton('speak', '', () => {
    const language = selected();
    if (language) void changeLanguage(language, useButton);
  });
  const description = h('p.aside', { role: 'status' });
  const describeSelected = () => {
    const language = selected();
    if (!language) return;
    useButton.hidden = language === current;
    useButton.textContent = language.languages.length > 1 ? 'Play this copy' : `Play in ${languageNames(language)}`;
    description.textContent = describeLanguage(language, current);
  };
  const list = h(
    'select',
    { 'aria-label': 'Language', 'data-f': 'tongue', onchange: describeSelected },
    languages.map((language) => h('option', { value: language.language }, shortLanguageNames(language))),
  );
  list.value = current.language;
  describeSelected();
  return [
    h('fieldset.sized', null, h('legend', null, 'Language'), h('div.key.choose', null, list, h('i')), useButton),
    description,
  ];
}
