import { DIGIT_KEYS, followArrowRing, followDigitKeys, holdWhileTouched } from '../../emulator/controls/touch-keys.ts';
import { KEY_LABELS } from '../../emulator/player/keys.ts';
import type { PhoneKey } from '../../emulator/player/keys.ts';
import { createButtonHint } from '../../shared/button-marks.ts';
import { $, $$ } from '../../shared/dom.ts';
import { h } from '../../shared/elements.ts';
import { settings } from '../settings.ts';
import { arrowRing, digitKeys, sill } from './game-elements.ts';
import { pressShownKey } from './key-presses.ts';

const LETTERS: Partial<Record<PhoneKey, string>> = {
  2: 'abc',
  3: 'def',
  4: 'ghi',
  5: 'jkl',
  6: 'mno',
  7: 'pqrs',
  8: 'tuv',
  9: 'wxyz',
  0: '␣',
};

export function setUpTouchKeys(): void {
  digitKeys.append(
    ...DIGIT_KEYS.map((key) =>
      h(
        'button.key',
        { type: 'button', tabIndex: -1, 'aria-label': KEY_LABELS[key], dataset: { key } },
        h('b', null, KEY_LABELS[key]),
        h('small', null, LETTERS[key] ?? ''),
        createButtonHint(),
      ),
    ),
  );
  followDigitKeys(digitKeys, pressShownKey);
  for (const button of $$('button', arrowRing)) button.tabIndex = -1;
  $('.ok', arrowRing).append(createButtonHint());
  followArrowRing(arrowRing, pressShownKey, () => settings.diagonals);
  for (const button of $$('.soft', sill)) {
    button.tabIndex = -1;
    holdWhileTouched(button, pressShownKey);
  }
}
