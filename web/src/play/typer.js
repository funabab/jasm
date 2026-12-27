// Letters to choose from with a controller, in place of a keyboard: in the search, and where a game
// has text to write.
import { $, $$, h } from './ui.js';
import { hint } from './marks.js';
import { focus, steer, push } from './steer.js';

const ROWS = '1234567890qwertyuiopasdfghjkl\bzxcvbnm ';
const SIGNS = ".,-@/:'";
const NUMBER = '1234567890.-+\b';
const NAMED = { '\b': ['Delete', '⌫', 'b2'], ' ': ['Space', 'Space', 'b3'] };

export class Typer {
  /** `type` gets each letter, and '\b' for the last one to go. A game's text has signs and small letters too; a number has only what belongs to one. */
  constructor(el, type, { signs, number } = {}) {
    this.el = el;
    this.type = type;
    this.last = null;
    this.big = false;
    this.chosen = false;
    this.signs = signs;
    const key = (k) => {
      const [name, face, by] = NAMED[k] ?? [];
      return h(
        'button' + (k === ' ' ? '.wide' : ''),
        {
          type: 'button',
          dataset: { k },
          'aria-label': name,
          onclick: () => type(this.signs && this.big ? k.toUpperCase() : k),
        },
        name ? [face, hint(by)] : k.toUpperCase(),
      );
    };
    el.classList.toggle('number', !!number);
    el.replaceChildren(...[...(number ? NUMBER : ROWS)].map(key));
    if (signs && !number) {
      el.append(
        h('button.wide', {
          type: 'button',
          dataset: { k: 'case' },
          onclick: () => {
            this.chosen = true;
            this.case(!this.big);
          },
        }),
        ...[...SIGNS].map(key),
      );
      this.case(false);
    }
  }
  get at() {
    return this.el.contains(document.activeElement);
  }
  key(k) {
    return $$('button', this.el).find((b) => b.dataset.k === k);
  }
  /** Large or small letters, as the text wants them, until the player says which. */
  capital(on) {
    if (this.key('case') && !this.chosen && on !== this.big) this.case(on);
  }
  case(on) {
    this.big = on;
    for (const b of $$('button', this.el))
      if (/^[a-z]$/.test(b.dataset.k)) b.textContent = on ? b.dataset.k.toUpperCase() : b.dataset.k;
    this.key('case').replaceChildren(on ? 'abc' : 'ABC', hint('b5'));
  }
  focus() {
    focus(this.last ?? this.key('t') ?? this.key('5'));
  }
  /** What a controller does here; true when there was a use for it. */
  pad(input, dir, again) {
    if (dir) {
      if (!this.at) {
        this.focus();
        return true;
      }
      const went = steer(this.el, dir);
      this.last = document.activeElement;
      return went;
    }
    const k = { b2: '\b', b3: ' ', b5: 'case' }[input];
    const b = k && this.key(k);
    if (b && (!again || k === '\b')) b.click();
    else if (input === 'b0' && !again) {
      if (this.at) push(this.el);
      else this.focus();
    }
    return !!b || input === 'b0';
  }
}
