// The one dialog of the page (#ask in components/Sheets.astro): a question before something that
// cannot be taken back, a word about something that went wrong, and "press a key". One at a time;
// a second waits for the first. While it is open it has every key and every button of a controller.
//   if (await ask({ title, text, yes: 'Delete', grave: true })) …
//   await tell({ title, text })
//   const v = await form({ title, body, acts, first })                               a step with parts of its own
//   const code = await press({ title, text, clear: true })                    a key's code, 'clear' or null
import { $, $$, getElementOf } from '../../shared/dom.ts';
import { h } from '../../shared/elements.ts';
import { reducedMotion } from '../../shared/media-queries.ts';
import type { Child } from '../../shared/elements.ts';
import { steer, way } from './focus-navigation.ts';
import { createButtonHint } from '../../shared/button-marks.ts';
import { dissolve } from '../../shared/dither.ts';

/** What an act can stand for, and with it what a dialog can answer. */
export type Answer = string | boolean | null;
/** What can be chosen: its words, what is answered then, and how its key looks. */
export type Choice<T extends Answer> = readonly [label: string, value: T | (() => T), face?: 'lit' | 'grave'];
export interface Words {
  title: Child;
  text?: string | string[];
}
/** What `form` is given. */
export interface Step<T extends Answer> extends Words {
  body?: Child;
  acts: Choice<T>[];
  wait?: boolean;
  first?: HTMLElement;
}
interface Whole<T extends Answer> extends Step<T> {
  /** The answer when it is closed with nothing chosen. */
  answer: T;
  /** For one that waits for a key: the answer that key gives. */
  keys?: (code: string) => T;
  begun?: (me: Now, end: (v: T) => void) => void;
}
/** The dialog that is open. */
interface Now {
  /** Closes it with nothing chosen. */
  shut(): void;
  key?: (code: string) => void;
}

const el = getElementOf(HTMLDialogElement, '#ask');
let line: Promise<unknown> = Promise.resolve();
let now: Now | null = null;
export const asking = (): boolean => !!now;

function open<T extends Answer>(
  role: 'dialog' | 'alertdialog',
  { title, text, body, acts, keys, answer, wait, begun, first }: Whole<T>,
): Promise<T> {
  const turn = line.then(
    () =>
      new Promise<T>((done) => {
        const end = (v: T) => {
          now = null;
          el.close();
          done(v);
        };
        const me: Now = { shut: () => end(answer), key: keys && ((code) => end(keys(code))) };
        now = me;
        el.setAttribute('role', role);
        el.replaceChildren(
          h(
            'div.ask-in',
            null,
            h('h2', { id: 'ask-title', tabindex: '-1' }, title),
            h(
              'div.ask-text',
              { id: 'ask-text' },
              [text].flat().map((t) => t && h('p', null, t)),
              body,
            ),
            h(
              'div.ask-acts',
              null,
              acts.map(([label, value, face], i) =>
                h(
                  'button.key' + (face ? '.' + face : ''),
                  {
                    type: 'button',
                    disabled: !!wait && face === 'lit',
                    onclick: () => {
                      if (now === me) end(typeof value === 'function' ? value() : value);
                    },
                  },
                  !i && createButtonHint(acts.length > 1 || (value === null && face !== 'lit') ? 'b1' : 'b0'),
                  h('span', null, label),
                ),
              ),
            ),
          ),
        );
        el.showModal();
        dissolve(el, true, reducedMotion.matches ? 0 : 200);
        // The choice that changes nothing comes first to the hand.
        (first ?? $(keys ? 'h2' : '.ask-acts button', el)).focus();
        begun?.(me, end);
      }),
  );
  line = turn.catch(() => {});
  return turn;
}
/** A question; true only when its `yes` was chosen. `grave`: what goes is gone. */
export const ask = ({
  title,
  text,
  yes,
  no = 'Cancel',
  grave,
}: Words & { yes: string; no?: string; grave?: boolean }): Promise<boolean> =>
  open<boolean>('alertdialog', {
    title,
    text,
    acts: [
      [no, false],
      [yes, true, grave ? 'grave' : 'lit'],
    ],
    answer: false,
  });
/** Something to know, with nothing to choose. */
export const tell = ({ title, text }: Words): Promise<null> =>
  open('alertdialog', { title, text, acts: [['OK', null, 'lit']], answer: null });
/** What `form` answers: the promise of what is chosen, or of null. */
export interface Form<T extends Answer> extends Promise<T | null> {
  end(v: T | null): void;
  ready(): void;
}
/**
 * A step with parts of its own (`body`); an act's value may be a function, asked when it is chosen.
 * `first` has the focus to begin with. The promise it answers has `end(v)` to close it from outside and, with `wait`, `ready()`: until
 * then the lit act is out of reach.
 */
export function form<T extends Answer>({ title, text, body, acts, wait, first }: Step<T>): Form<T> {
  let mine: { me: Now; end: (v: T | null) => void } | undefined;
  let early: [T | null] | undefined;
  let ready = !wait;
  const light = () => {
    ready = true;
    if (mine && now === mine.me)
      for (const b of $$('.ask-acts button', el)) if (b instanceof HTMLButtonElement) b.disabled = false;
  };
  const p = open<T | null>('dialog', {
    title,
    text,
    body,
    acts,
    first,
    answer: null,
    wait,
    begun(me, end) {
      mine = { me, end };
      if (early) end(early[0]);
      else if (ready) light();
    },
  });
  return Object.assign(p, {
    end(v: T | null) {
      if (mine) {
        if (now === mine.me) mine.end(v);
      } else early = [v];
    },
    ready: light,
  });
}
/** Waits for a key. */
export const press = ({ title, text, clear }: Words & { clear?: boolean }): Promise<string | null> =>
  open<string | null>('dialog', {
    keys: (code) => (/^(Delete|Backspace)$/.test(code) ? 'clear' : code),
    title,
    text,
    acts: [['Cancel', null], ...(clear ? [['Clear', 'clear'] as const] : [])],
    answer: null,
  });

// However it is closed there is an answer: Escape, the way back on a phone, a press beside it. The
// event comes late, when the next question may be open already.
el.addEventListener('close', () => {
  if (!el.open) now?.shut();
});
el.addEventListener('click', (e) => {
  if (e.target === el) now?.shut();
});
// Before anything else on the page hears it.
addEventListener(
  'keydown',
  (e) => {
    if (!now) return;
    e.stopImmediatePropagation();
    if (e.code === 'Escape') {
      e.preventDefault();
      now.shut();
      return;
    }
    // A key still down from before is no answer.
    if (!now.key) {
      if (e.repeat && /^(Numpad)?Enter$|^Space$/.test(e.code)) e.preventDefault();
      return;
    }
    // The browser's own shortcuts go on working.
    if (e.metaKey || !e.code || e.repeat || /^(Meta|OS)/.test(e.code)) return;
    e.preventDefault();
    now.key(e.code);
  },
  true,
);
/** A controller's button; true when the dialog had it. */
export function pad(input: string, down: boolean, again?: boolean): boolean {
  if (!now) return false;
  if (!down) return true;
  const dir = way(input);
  if (dir) steer(el, dir);
  else if (again) return true;
  else if (input === 'b1') now.shut();
  else if (input === 'b0') document.activeElement?.closest<HTMLElement>('#ask button')?.click();
  return true;
}
