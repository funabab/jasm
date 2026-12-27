// Typing into a game that has letters on its number keys and shows them in a picture of its own
// (js/letters.ts). A button in the bar says whether keys are letters. It comes on by itself when the
// game takes letters, and brings what the visitor has: the keyboard of a computer, that of a phone,
// which opens only for a tap, or with a controller letters to choose from in the keypad's place.
import { $ } from '../../shared/dom.ts';
import { h } from '../../shared/elements.ts';
import { coarsePointer } from '../../shared/media-queries.ts';
import { Typer } from '../interface/letter-picker.ts';
import { way } from '../interface/focus-navigation.ts';
import { isPhoneKey } from '../../emulator/player/keys.ts';
import type { Player, PlayerEvents } from '../../emulator/player/player.ts';

export class Typing {
  private readonly root: HTMLElement;
  private readonly player: () => Player | null;
  private readonly changed: () => void;
  readonly button: HTMLElement;
  readonly field: HTMLInputElement;
  /** Whether keys are letters, and whether a phone's keyboard brings them. */
  on = false;
  touch = false;
  /** The letters to choose from with a controller. */
  typer: Typer | null = null;
  /** The game takes letters now; the visitor wanted none; they wanted them before the game did. */
  private asks = false;
  private refused = false;
  private chosen = false;
  /** Whether the phone's keyboard is open, when it was left, and what was in the field last. */
  private opened = false;
  private closed = 0;
  private was = '';
  /** `changed` is called when the mode goes on or off, `player` answers the game that runs. */
  constructor(root: HTMLElement, { player, changed }: { player: () => Player | null; changed: () => void }) {
    this.root = root;
    this.player = player;
    this.changed = changed;
    this.button = $('#type', root);
    // Holds the phone's keyboard open. What is written in it is only looked at for what changed.
    this.field = h('input.type-field', {
      type: 'text',
      autocomplete: 'off',
      autocapitalize: 'words',
      spellcheck: false,
      tabIndex: -1,
      'aria-label': 'Letters for the game',
    });
    this.field.setAttribute('autocorrect', 'off');
    this.field.enterKeyHint = 'done';
    this.button.after(this.field);
    this.button.onclick = () => {
      if (performance.now() - this.closed < 400) return;
      this.set(!this.on, true);
    };
    this.field.addEventListener('input', () => this.wrote());
    this.field.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && !/^Arrow/.test(e.code)) return;
      e.preventDefault();
      const k = e.key === 'Enter' ? 'fire' : e.code.slice(5).toLowerCase();
      if (!isPhoneKey(k)) return;
      const p = this.player();
      p?.press(k, 'field', true);
      setTimeout(() => p?.press(k, 'field', false), 100);
    });
    this.field.addEventListener('blur', () => {
      if (this.on && this.touch && document.hasFocus()) {
        this.set(false, true);
        this.closed = performance.now();
      }
    });
    // A tap on the game's own keys leaves the phone's keyboard open.
    root.addEventListener('mousedown', (e) => {
      if (this.on && this.touch && e.target !== this.field) e.preventDefault();
    });
    const eye = globalThis.visualViewport;
    eye?.addEventListener('resize', () => {
      if (!this.on || !this.touch) return;
      const open = innerHeight - eye.height > 120;
      if (this.opened && !open) {
        this.field.blur();
        return;
      } // Android closes its keyboard without leaving the field
      this.opened = open;
      this.changed();
    });
  }
  private get byPad() {
    return document.documentElement.classList.contains('by-pad');
  }
  /** What the worker found out: whether the game has such letters at all, and whether it takes them now. */
  heard({ isAvailable: able, isActive: on }: PlayerEvents['letterTyping']): void {
    this.button.hidden = !able;
    if (on && !this.asks) {
      if (!this.on && !this.refused) {
        if (coarsePointer.matches && !this.byPad) this.ask(true);
        else this.set(true);
      }
    } else if (!on) {
      this.refused = false;
      this.ask(false);
      if (this.on && !this.chosen) this.set(false);
    }
    this.asks = on;
  }
  /** On a phone the button lights up: its keyboard opens only when somebody taps. */
  private ask(on: boolean) {
    this.button.classList.toggle('asks', on);
  }
  set(on: boolean, chosen = false): void {
    if (on === this.on) return;
    this.on = on;
    this.chosen = chosen && on && !this.asks;
    this.refused = !on && this.asks;
    this.ask(!on && this.asks && coarsePointer.matches);
    this.touch = on && coarsePointer.matches && !this.byPad;
    this.opened = false;
    this.button.setAttribute('aria-pressed', String(on));
    this.button.title = on ? 'Back to game keys' : 'Type letters (T)';
    this.button.setAttribute('aria-label', on ? 'Back to game keys' : 'Type letters');
    this.root.classList.toggle('spelling', on);
    if (on && this.touch) {
      this.field.value = this.was = '';
      this.field.focus({ preventScroll: true });
    } else if (!on && document.activeElement === this.field) this.field.blur();
    if (on && this.byPad) this.letters();
    if (!on) {
      this.typer?.el.remove();
      this.typer = null;
      this.touch = false;
    }
    this.changed();
  }
  private send(ch: string) {
    const p = this.player();
    if (p && !p.isPaused) p.typeLetter(ch);
  }
  /** What the phone's keyboard changed: suggestions and corrections replace whole words. */
  private wrote() {
    const now = this.field.value;
    const was = this.was;
    let i = 0;
    while (i < now.length && now[i] === was[i]) i++;
    for (let k = was.length; k > i; k--) this.send('\b');
    for (const ch of now.slice(i)) this.send(ch);
    this.was = now;
  }
  /** A key of a real keyboard; true when it was a letter for the game. */
  key(e: KeyboardEvent): boolean {
    const letter = e.key.length === 1 || e.key === 'Backspace';
    if (!this.on && !(this.asks && !this.refused && /^[a-z]$/i.test(e.key))) return false;
    if (!letter) return false;
    if (!this.on) this.set(true);
    e.preventDefault();
    this.send(e.key === 'Backspace' ? '\b' : e.key);
    return true;
  }
  private letters() {
    if (this.typer) return;
    this.typer = new Typer(
      h('div.typer.spell', { role: 'group', 'aria-label': 'Letters to type with' }),
      (k) => this.send(k),
      { signs: false },
    );
    $('.stage', this.root).append(this.typer.el);
    this.typer.focus();
  }
  /** A button of a controller; true when it was meant for the letters. */
  pad(input: string, on: boolean, again?: boolean): boolean {
    if (!this.on && this.asks && !this.refused && on) {
      this.set(true, true);
      return true;
    } // the phone was asked for its keyboard, and a controller answers
    if (!this.on) return false;
    if (!this.typer) {
      if (!on) return false;
      this.touch = false;
      this.field.blur();
      this.letters();
      this.changed();
      return true;
    }
    if (!on) return false;
    if (input === 'b1') {
      this.set(false, true);
      return true;
    }
    return this.typer.pad(input, way(input), again) || !!way(input);
  }
  /** Another game, or none. */
  clear(): void {
    this.asks = this.refused = false;
    this.set(false);
    this.ask(false);
    this.button.hidden = true;
  }
}
