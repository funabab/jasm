// Letters to choose from with a controller, in place of a keyboard: in the search, and where a game
// has text to write.
import { $$ } from '../../shared/dom.ts';
import { h } from '../../shared/elements.ts';
import { createButtonHint } from '../../shared/button-marks.ts';
import { focus, steer, push } from './focus-navigation.ts';
import type { Way } from './focus-navigation.ts';

const ROWS = '1234567890qwertyuiopasdfghjkl\bzxcvbnm ';
const SIGNS = ".,-@/:'";
const NUMBER = '1234567890.-+\b';
const NAMED: Record<string, { name: string; face: string; by: string }> = {
  '\b': { name: 'Delete', face: '⌫', by: 'b2' },
  ' ': { name: 'Space', face: 'Space', by: 'b3' },
};
/** What the buttons of a controller write while there are letters. */
const SHORT: Record<string, string> = { b2: '\b', b3: ' ', b5: 'case' };

export class Typer {
  readonly el: HTMLElement;
  /** Which part of a screen the letters are for; whoever has more than one notes it here. */
  item: number | undefined;
  private last: HTMLElement | null = null;
  private big = false;
  private chosen = false;
  /** `type` gets each letter, and '\b' for the last one to go. A game's text has signs and small letters too; a number has only what belongs to one. */
  constructor(
    el: HTMLElement,
    type: (k: string) => void,
    { signs = false, number = false }: { signs?: boolean; number?: boolean } = {},
  ) {
    this.el = el;
    const key = (k: string) => {
      const named = NAMED[k];
      return h(
        'button' + (k === ' ' ? '.wide' : ''),
        {
          type: 'button',
          dataset: { k },
          'aria-label': named?.name,
          onclick: () => type(signs && this.big ? k.toUpperCase() : k),
        },
        named ? [named.face, createButtonHint(named.by)] : k.toUpperCase(),
      );
    };
    el.classList.toggle('number', number);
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
  private get at(): boolean {
    return this.el.contains(document.activeElement);
  }
  private key(k: string) {
    return $$('button', this.el).find((b) => b.dataset.k === k);
  }
  /** Large or small letters, as the text wants them, until the player says which. */
  capital(on: boolean): void {
    if (this.key('case') && !this.chosen && on !== this.big) this.case(on);
  }
  private case(on: boolean) {
    this.big = on;
    for (const b of $$('button', this.el)) {
      const k = b.dataset.k ?? '';
      if (/^[a-z]$/.test(k)) b.textContent = on ? k.toUpperCase() : k;
    }
    this.key('case')?.replaceChildren(on ? 'abc' : 'ABC', createButtonHint('b5'));
  }
  focus(): void {
    focus(this.last ?? this.key('t') ?? this.key('5'));
  }
  /** What a controller does here; true when there was a use for it. */
  pad(input: string, dir?: Way | null, again?: boolean): boolean {
    if (dir) {
      if (!this.at) {
        this.focus();
        return true;
      }
      const went = steer(this.el, dir);
      this.last = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      return went;
    }
    const k = SHORT[input];
    const b = k && this.key(k);
    if (b && (!again || k === '\b')) b.click();
    else if (input === 'b0' && !again) {
      if (this.at) push(this.el);
      else this.focus();
    }
    return !!b || input === 'b0';
  }
}
