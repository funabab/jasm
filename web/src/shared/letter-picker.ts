import { $$, focusedElement } from './dom.ts';
import { h } from './elements.ts';
import type { Child } from './elements.ts';
import { focus, moveFocus, pressFocused } from './focus-navigation.ts';
import type { Direction } from './focus-navigation.ts';

interface LetterPickerOptions {
  signs?: boolean;
  number?: boolean;
  createHint: (input: string) => Child;
}

const LETTERS_AND_DIGITS = '1234567890qwertyuiopasdfghjkl\bzxcvbnm ';
const SIGNS = ".,-@/:'";
const NUMBER_CHARACTERS = '1234567890.-+\b';
const NAMED_KEYS: Record<string, { name: string; face: string; button: string }> = {
  '\b': { name: 'Delete', face: '⌫', button: 'b2' },
  ' ': { name: 'Space', face: 'Space', button: 'b3' },
};
const CASE_KEY = 'case';
const CASE_BUTTON = 'b5';
const KEY_OF_BUTTON: Record<string, string> = { b2: '\b', b3: ' ', [CASE_BUTTON]: CASE_KEY };

export class LetterPicker {
  readonly el: HTMLElement;
  private readonly createHint: LetterPickerOptions['createHint'];
  private lastFocused: HTMLElement | null = null;
  private isUpperCase = false;
  private isCaseChosen = false;

  constructor(
    el: HTMLElement,
    type: (character: string) => void,
    { signs = false, number = false, createHint }: LetterPickerOptions,
  ) {
    this.el = el;
    this.createHint = createHint;
    const createKey = (character: string) => {
      const named = NAMED_KEYS[character];
      return h(
        character === ' ' ? 'button.wide' : 'button',
        {
          type: 'button',
          dataset: { k: character },
          'aria-label': named?.name,
          onclick: () => type(signs && this.isUpperCase ? character.toUpperCase() : character),
        },
        named ? [named.face, createHint(named.button)] : character.toUpperCase(),
      );
    };
    el.classList.toggle('number', number);
    el.replaceChildren(...[...(number ? NUMBER_CHARACTERS : LETTERS_AND_DIGITS)].map(createKey));
    if (signs && !number) {
      const caseKey = h('button.wide', { type: 'button', dataset: { k: CASE_KEY } });
      caseKey.onclick = () => {
        this.isCaseChosen = true;
        this.setUpperCase(!this.isUpperCase);
      };
      el.append(caseKey, ...[...SIGNS].map(createKey));
      this.setUpperCase(false);
    }
  }

  suggestCapitals(isSuggested: boolean): void {
    if (this.findKey(CASE_KEY) && !this.isCaseChosen && isSuggested !== this.isUpperCase)
      this.setUpperCase(isSuggested);
  }

  focus(): void {
    focus(this.lastFocused ?? this.findKey('t') ?? this.findKey('5'));
  }

  handleInput(input: string, direction?: Direction | null, isRepeat = false): boolean {
    if (direction) return this.move(direction);
    const character = KEY_OF_BUTTON[input];
    const key = character && this.findKey(character);
    if (key) {
      if (!isRepeat || character === '\b') key.click();
      return true;
    }
    if (input !== 'b0') return false;
    if (!isRepeat) {
      if (this.hasFocus()) pressFocused(this.el);
      else this.focus();
    }
    return true;
  }

  private move(direction: Direction): boolean {
    if (!this.hasFocus()) {
      this.focus();
      return true;
    }
    const hasMoved = moveFocus(this.el, direction);
    const focused = focusedElement();
    this.lastFocused = focused instanceof HTMLElement ? focused : null;
    return hasMoved;
  }

  private hasFocus(): boolean {
    return this.el.contains(focusedElement());
  }

  private findKey(character: string) {
    return $$('button', this.el).find((button) => button.dataset.k === character);
  }

  private setUpperCase(isUpperCase: boolean) {
    this.isUpperCase = isUpperCase;
    for (const button of $$('button', this.el)) {
      const { k: character = '' } = button.dataset;
      if (/^[a-z]$/.test(character)) button.textContent = isUpperCase ? character.toUpperCase() : character;
    }
    const caseKey = this.findKey(CASE_KEY);
    const hint = this.createHint(CASE_BUTTON);
    caseKey?.replaceChildren(isUpperCase ? 'abc' : 'ABC', ...(hint instanceof Node ? [hint] : []));
  }
}
