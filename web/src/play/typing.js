// Typing into a game that has letters on its number keys and shows them in a picture of its own
// (js/letters.js). A button in the bar says whether keys are letters. It comes on by itself when the
// game takes letters, and brings what the visitor has: the keyboard of a computer, that of a phone,
// which opens only for a tap, or with a controller letters to choose from in the keypad's place.
import { $, h, coarse } from './ui.js';
import { Typer } from './typer.js';
import { way } from './steer.js';

export class Typing {
  /** `changed` is called when the mode goes on or off, `player` answers the game that runs. */
  constructor(root, { player, changed }) {
    Object.assign(this, { root, player, changed, on: false, asks: false, refused: false, typer: null, closed: 0 });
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
    globalThis.visualViewport?.addEventListener('resize', () => {
      if (!this.on || !this.touch) return;
      const open = innerHeight - visualViewport.height > 120;
      if (this.opened && !open) {
        this.field.blur();
        return;
      } // Android closes its keyboard without leaving the field
      this.opened = open;
      this.changed();
    });
  }
  get byPad() {
    return document.documentElement.classList.contains('by-pad');
  }
  /** What the worker found out: whether the game has such letters at all, and whether it takes them now. */
  heard({ able, on }) {
    this.button.hidden = !able;
    if (on && !this.asks) {
      if (!this.on && !this.refused) {
        if (coarse.matches && !this.byPad) this.ask(true);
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
  ask(on) {
    this.button.classList.toggle('asks', on);
  }
  set(on, chosen = false) {
    if (on === this.on) return;
    this.on = on;
    this.chosen = chosen && on && !this.asks;
    this.refused = !on && this.asks;
    this.ask(!on && this.asks && coarse.matches);
    this.touch = on && coarse.matches && !this.byPad;
    this.opened = false;
    this.button.setAttribute('aria-pressed', on);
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
  send(ch) {
    const p = this.player();
    if (p && !p.paused) p.letter(ch);
  }
  /** What the phone's keyboard changed: suggestions and corrections replace whole words. */
  wrote() {
    const now = this.field.value;
    const was = this.was;
    let i = 0;
    while (i < now.length && now[i] === was[i]) i++;
    for (let k = was.length; k > i; k--) this.send('\b');
    for (const ch of now.slice(i)) this.send(ch);
    this.was = now;
  }
  /** A key of a real keyboard; true when it was a letter for the game. */
  key(e) {
    const letter = e.key.length === 1 || e.key === 'Backspace';
    if (!this.on && !(this.asks && !this.refused && /^[a-z]$/i.test(e.key))) return false;
    if (!letter) return false;
    if (!this.on) this.set(true);
    e.preventDefault();
    this.send(e.key === 'Backspace' ? '\b' : e.key);
    return true;
  }
  letters() {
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
  pad(input, on, again) {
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
  clear() {
    this.asks = this.refused = false;
    this.set(false);
    this.ask(false);
    this.button.hidden = true;
  }
}
