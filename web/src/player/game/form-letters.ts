import { TEXT_IS_FIXED, TEXT_RULE_MASK, TextRule } from '../../emulator/player/phone-screen-state.ts';
import { h } from '../../shared/elements.ts';
import { directionOf } from '../interface/focus-navigation.ts';
import { LetterPicker } from '../interface/letter-picker.ts';
import { ignoreHeldButtons, releaseControllerKeys } from './controller-keys.ts';
import { state } from './game-state.ts';

const NUMBER_RULES: number[] = [TextRule.numeric, TextRule.phone, TextRule.decimal];
const STARTS_SENTENCE = /(^|[.!?]\s+)$/;

let letterPicker: LetterPicker | null = null;
let fieldIndex = -1;

export function updateCapitals(): void {
  const field = state.phoneScreens?.screen?.items?.[fieldIndex];
  if (!letterPicker || !field) return;
  const hasRule = !!((field.rule ?? 0) & TEXT_RULE_MASK);
  letterPicker.suggestCapitals(!hasRule && STARTS_SENTENCE.test(field.text ?? ''));
}

function closeLetterPicker() {
  letterPicker?.el.remove();
  letterPicker = null;
}

export function typeIntoForm(input: string, isDown: boolean, isRepeated: boolean): boolean {
  const { phoneScreens } = state;
  const screen = phoneScreens?.root.hidden ? undefined : phoneScreens?.screen;
  if (screen?.menu != null) return false;
  const focusedIndex = screen?.focus ?? -1;
  const item = screen?.items?.[focusedIndex];
  const isPickerOutdated =
    letterPicker && (!letterPicker.el.isConnected || item?.kind !== 'field' || fieldIndex !== focusedIndex);
  if (isPickerOutdated) closeLetterPicker();
  const rule = item?.rule ?? 0;
  if (!isDown || !phoneScreens || item?.kind !== 'field' || rule & TEXT_IS_FIXED) return false;
  const direction = directionOf(input);
  if (!letterPicker) {
    if (input !== 'b0' || isRepeated) return false;
    releaseControllerKeys();
    letterPicker = new LetterPicker(
      h('div.typer', { role: 'group', 'aria-label': 'Letters to type with' }),
      (character) => state.player?.typeCharacter(character),
      { signs: true, number: NUMBER_RULES.includes(rule & TEXT_RULE_MASK) },
    );
    fieldIndex = focusedIndex;
    phoneScreens.root.append(letterPicker.el);
    updateCapitals();
    letterPicker.focus();
    phoneScreens.items[focusedIndex]?.root.scrollIntoView({ block: 'nearest' });
  } else if (input === 'b1') closeLetterPicker();
  else if (!letterPicker.handleInput(input, direction, isRepeated) && !direction) return false;
  ignoreHeldButtons();
  return true;
}
