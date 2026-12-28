import { directionOf } from '../../shared/focus-navigation.ts';
import type { Child } from '../../shared/elements.ts';
import { h } from '../../shared/elements.ts';
import { LetterPicker } from '../../shared/letter-picker.ts';
import { TEXT_IS_FIXED, TEXT_RULE_MASK, TextRule } from '../player/phone-screen-state.ts';
import type { PhoneScreens } from '../player/phone-screens.ts';

interface FormLettersHost {
  phoneScreens(): PhoneScreens | null;
  type(character: string): void;
  releaseKeys(): void;
  ignoreHeldButtons(): void;
  createHint(input: string): Child;
}

const NUMBER_RULES: number[] = [TextRule.numeric, TextRule.phone, TextRule.decimal];
const STARTS_SENTENCE = /(^|[.!?]\s+)$/;

export class FormLetters {
  private readonly host: FormLettersHost;
  private letterPicker: LetterPicker | null = null;
  private fieldIndex = -1;

  constructor(host: FormLettersHost) {
    this.host = host;
  }

  updateCapitals(): void {
    const field = this.host.phoneScreens()?.screen?.items?.[this.fieldIndex];
    if (!this.letterPicker || !field) return;
    const hasRule = !!((field.rule ?? 0) & TEXT_RULE_MASK);
    this.letterPicker.suggestCapitals(!hasRule && STARTS_SENTENCE.test(field.text ?? ''));
  }

  handleInput(input: string, isDown: boolean, isRepeated: boolean): boolean {
    const phoneScreens = this.host.phoneScreens();
    const screen = phoneScreens?.root.hidden ? undefined : phoneScreens?.screen;
    if (screen?.menu != null) return false;
    const focusedIndex = screen?.focus ?? -1;
    const item = screen?.items?.[focusedIndex];
    const { letterPicker } = this;
    const isPickerOutdated =
      letterPicker && (!letterPicker.el.isConnected || item?.kind !== 'field' || this.fieldIndex !== focusedIndex);
    if (isPickerOutdated) this.close();
    const rule = item?.rule ?? 0;
    if (!isDown || !phoneScreens || item?.kind !== 'field' || rule & TEXT_IS_FIXED) return false;
    const direction = directionOf(input);
    if (!this.letterPicker) {
      if (input !== 'b0' || isRepeated) return false;
      this.host.releaseKeys();
      this.open(phoneScreens, focusedIndex, NUMBER_RULES.includes(rule & TEXT_RULE_MASK));
    } else if (input === 'b1') this.close();
    else if (!this.letterPicker.handleInput(input, direction, isRepeated) && !direction) return false;
    this.host.ignoreHeldButtons();
    return true;
  }

  private open(phoneScreens: PhoneScreens, fieldIndex: number, isNumber: boolean) {
    const letterPicker = new LetterPicker(
      h('div.typer', { role: 'group', 'aria-label': 'Letters to type with' }),
      (character) => this.host.type(character),
      { signs: true, number: isNumber, createHint: this.host.createHint },
    );
    this.letterPicker = letterPicker;
    this.fieldIndex = fieldIndex;
    phoneScreens.root.append(letterPicker.el);
    this.updateCapitals();
    letterPicker.focus();
    phoneScreens.items[fieldIndex]?.root.scrollIntoView({ block: 'nearest' });
  }

  private close() {
    this.letterPicker?.el.remove();
    this.letterPicker = null;
  }
}
