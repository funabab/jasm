import { focusedElement } from '../../shared/dom.ts';
import { h } from '../../shared/elements.ts';
import type { Child } from '../../shared/elements.ts';
import { isPhoneKey } from '../player/keys.ts';
import type { Player, PlayerEvents } from '../player/player.ts';
import { directionOf, isControllerInUse } from '../../shared/focus-navigation.ts';
import { LetterPicker } from '../../shared/letter-picker.ts';

const MIN_TOUCH_KEYBOARD_HEIGHT = 120;
const IGNORE_BUTTON_AFTER_BLUR_MS = 400;
const FIELD_KEY_HOLD_MS = 100;

interface TextEntryParts {
  root: HTMLElement;
  button: HTMLElement;
  pickerPlace: HTMLElement;
  player(): Player | null;
  createHint(input: string): Child;
  signal?: AbortSignal;
}

const usesFingers = () => matchMedia('(pointer: coarse)').matches;

export class TextEntry {
  isOn = false;
  usesTouchKeyboard = false;
  letterPicker: LetterPicker | null = null;
  onChange = (): void => {};
  readonly button: HTMLElement;
  readonly field = h('input.type-field', {
    type: 'text',
    autocomplete: 'off',
    autocapitalize: 'words',
    spellcheck: false,
    tabIndex: -1,
    'aria-label': 'Letters for the game',
  });
  private readonly parts: TextEntryParts;
  private gameWantsLetters = false;
  private isRefused = false;
  private wasChosenEarly = false;
  private isTouchKeyboardOpen = false;
  private fieldLeftAt = 0;
  private lastFieldText = '';

  constructor(parts: TextEntryParts) {
    this.parts = parts;
    this.button = parts.button;
    const { button, field } = this;
    field.setAttribute('autocorrect', 'off');
    field.enterKeyHint = 'done';
    button.after(field);
    button.onclick = () => {
      const buttonClosedKeyboard = performance.now() - this.fieldLeftAt < IGNORE_BUTTON_AFTER_BLUR_MS;
      if (!buttonClosedKeyboard) this.toggle(!this.isOn, { byVisitor: true });
    };
    field.addEventListener('input', () => this.sendFieldChanges());
    field.addEventListener('keydown', (e) => this.pressGameKeyFromField(e));
    field.addEventListener('blur', () => {
      if (!this.isOn || !this.usesTouchKeyboard || !document.hasFocus()) return;
      this.toggle(false, { byVisitor: true });
      this.fieldLeftAt = performance.now();
    });
    parts.root.addEventListener('mousedown', (e) => {
      if (this.isOn && this.usesTouchKeyboard && e.target !== field) e.preventDefault();
    });
    const viewport = globalThis.visualViewport;
    viewport?.addEventListener('resize', () => this.followTouchKeyboard(innerHeight - viewport.height), {
      signal: parts.signal,
    });
  }

  handleAvailability({ isAvailable, isActive }: PlayerEvents['letterTyping']): void {
    this.button.hidden = !isAvailable;
    if (isActive && !this.gameWantsLetters) {
      if (!this.isOn && !this.isRefused) {
        if (usesFingers() && !isControllerInUse()) this.highlightButton(true);
        else this.toggle(true);
      }
    } else if (!isActive) {
      this.isRefused = false;
      this.highlightButton(false);
      if (this.isOn && !this.wasChosenEarly) this.toggle(false);
    }
    this.gameWantsLetters = isActive;
  }

  toggle(on: boolean, { byVisitor = false } = {}): void {
    if (on === this.isOn) return;
    this.isOn = on;
    this.wasChosenEarly = byVisitor && on && !this.gameWantsLetters;
    this.isRefused = !on && this.gameWantsLetters;
    this.highlightButton(!on && this.gameWantsLetters && usesFingers());
    this.usesTouchKeyboard = on && usesFingers() && !isControllerInUse();
    this.isTouchKeyboardOpen = false;
    this.button.setAttribute('aria-pressed', String(on));
    this.button.title = on ? 'Back to game keys' : 'Type letters (T)';
    this.button.setAttribute('aria-label', on ? 'Back to game keys' : 'Type letters');
    this.parts.root.classList.toggle('spelling', on);
    if (on && this.usesTouchKeyboard) {
      this.field.value = this.lastFieldText = '';
      this.field.focus({ preventScroll: true });
    } else if (!on && focusedElement() === this.field) this.field.blur();
    if (on && isControllerInUse()) this.showLetterPicker();
    if (!on) {
      this.letterPicker?.el.remove();
      this.letterPicker = null;
      this.usesTouchKeyboard = false;
    }
    this.onChange();
  }

  handleKey(e: KeyboardEvent): boolean {
    const isCharacter = e.key.length === 1 || e.key === 'Backspace';
    if (!isCharacter) return false;
    if (!this.isOn) {
      const startsTyping = this.gameWantsLetters && !this.isRefused && /^[a-z]$/i.test(e.key);
      if (!startsTyping) return false;
      this.toggle(true);
    }
    e.preventDefault();
    this.send(e.key === 'Backspace' ? '\b' : e.key);
    return true;
  }

  handleControllerInput(input: string, isDown: boolean, isRepeated: boolean): boolean {
    if (!this.isOn) {
      if (!this.gameWantsLetters || this.isRefused || !isDown) return false;
      this.toggle(true, { byVisitor: true });
      return true;
    }
    if (!isDown) return false;
    if (!this.letterPicker) {
      this.usesTouchKeyboard = false;
      this.field.blur();
      this.showLetterPicker();
      this.onChange();
      return true;
    }
    if (input === 'b1') {
      this.toggle(false, { byVisitor: true });
      return true;
    }
    const direction = directionOf(input);
    return this.letterPicker.handleInput(input, direction, isRepeated) || !!direction;
  }

  reset(): void {
    this.gameWantsLetters = this.isRefused = false;
    this.toggle(false);
    this.highlightButton(false);
    this.button.hidden = true;
  }

  private highlightButton(on: boolean) {
    this.button.classList.toggle('asks', on);
  }

  private send(character: string) {
    const player = this.parts.player();
    if (player && !player.isPaused) player.typeLetter(character);
  }

  private sendFieldChanges() {
    const text = this.field.value;
    const previous = this.lastFieldText;
    let unchanged = 0;
    while (unchanged < text.length && text[unchanged] === previous[unchanged]) unchanged++;
    for (let i = previous.length; i > unchanged; i--) this.send('\b');
    for (const character of text.slice(unchanged)) this.send(character);
    this.lastFieldText = text;
  }

  private pressGameKeyFromField(e: KeyboardEvent) {
    if (e.key !== 'Enter' && !e.code.startsWith('Arrow')) return;
    e.preventDefault();
    const key = e.key === 'Enter' ? 'fire' : e.code.slice('Arrow'.length).toLowerCase();
    if (!isPhoneKey(key)) return;
    const player = this.parts.player();
    player?.press(key, 'field', true);
    setTimeout(() => player?.press(key, 'field', false), FIELD_KEY_HOLD_MS);
  }

  private followTouchKeyboard(coveredHeight: number) {
    if (!this.isOn || !this.usesTouchKeyboard) return;
    const isOpen = coveredHeight > MIN_TOUCH_KEYBOARD_HEIGHT;
    const wasClosedByAndroid = this.isTouchKeyboardOpen && !isOpen;
    if (wasClosedByAndroid) {
      this.field.blur();
      return;
    }
    this.isTouchKeyboardOpen = isOpen;
    this.onChange();
  }

  private showLetterPicker() {
    if (this.letterPicker) return;
    this.letterPicker = new LetterPicker(
      h('div.typer.spell', { role: 'group', 'aria-label': 'Letters to type with' }),
      (character) => this.send(character),
      { createHint: this.parts.createHint },
    );
    this.parts.pickerPlace.append(this.letterPicker.el);
    this.letterPicker.focus();
  }
}
