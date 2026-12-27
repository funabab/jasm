// The one dialog of the page (#ask in components/Sheets.astro): a question before something that
// cannot be taken back, a word about something that went wrong, and "press a key". One at a time;
// a second waits for the first. While it is open it has every key and every button of a controller.
//   if (await ask({ title, text, yes: 'Delete', grave: true })) …
//   await tell({ title, text })
//   const v = await form({ title, body, acts, first })                               a step with parts of its own
//   const code = await press({ title, text, clear: true })                    a key's code, 'clear' or null
import { $, $$, h, reduced } from './ui.js';
import { steer, way } from './steer.js';
import { hint } from './marks.js';
import { dissolve } from '../../js/dither.js';

const el = $('#ask');
let line = Promise.resolve();
let now = null;
export const asking = () => !!now;

function open(role, { title, text, body, acts, keys, answer, wait, begun, first }) {
  const turn = line.then(
    () =>
      new Promise((done) => {
        now = {
          keys,
          answer,
          end(v) {
            now = null;
            el.close();
            done(v);
          },
        };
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
                    onclick: () => now?.end(typeof value === 'function' ? value() : value),
                  },
                  !i && hint(acts.length > 1 || (value === null && face !== 'lit') ? 'b1' : 'b0'),
                  h('span', null, label),
                ),
              ),
            ),
          ),
        );
        el.showModal();
        dissolve(el, true, reduced.matches ? 0 : 200);
        // The choice that changes nothing comes first to the hand.
        (first ?? $(keys ? 'h2' : '.ask-acts button', el)).focus();
        begun?.();
      }),
  );
  line = turn.catch(() => {});
  return turn;
}
/** A question; true only when its `yes` was chosen. `grave`: what goes is gone. */
export const ask = ({ title, text, yes, no = 'Cancel', grave }) =>
  open('alertdialog', {
    title,
    text,
    acts: [
      [no, false],
      [yes, true, grave ? 'grave' : 'lit'],
    ],
    answer: false,
  });
/** Something to know, with nothing to choose. */
export const tell = ({ title, text }) =>
  open('alertdialog', { title, text, acts: [['OK', null, 'lit']], answer: null });
/**
 * A step with parts of its own (`body`); an act's value may be a function, asked when it is chosen.
 * `first` has the focus to begin with. The promise it answers has `end(v)` to close it from outside and, with `wait`, `ready()`: until
 * then the lit act is out of reach.
 */
export function form({ title, text, body, acts, wait, first }) {
  let mine = null;
  let early;
  let ready = !wait;
  const p = open('dialog', {
    title,
    text,
    body,
    acts,
    first,
    answer: null,
    wait,
    begun() {
      mine = now;
      if (early) mine.end(early[0]);
      else if (ready) p.ready();
    },
  });
  p.end = (v) => {
    if (mine) {
      if (now === mine) mine.end(v);
    } else early = [v];
  };
  p.ready = () => {
    ready = true;
    if (mine && now === mine) for (const b of $$('.ask-acts button', el)) b.disabled = false;
  };
  return p;
}
/** Waits for a key. */
export const press = ({ title, text, clear }) =>
  open('dialog', {
    keys: true,
    title,
    text,
    acts: [['Cancel', null], clear && ['Clear', 'clear']].filter(Boolean),
    answer: null,
  });

// However it is closed there is an answer: Escape, the way back on a phone, a press beside it. The
// event comes late, when the next question may be open already.
el.addEventListener('close', () => {
  if (!el.open) now?.end(now.answer);
});
el.addEventListener('click', (e) => {
  if (e.target === el) now?.end(now.answer);
});
// Before anything else on the page hears it.
addEventListener(
  'keydown',
  (e) => {
    if (!now) return;
    e.stopImmediatePropagation();
    if (e.code === 'Escape') {
      e.preventDefault();
      now.end(now.answer);
      return;
    }
    // A key still down from before is no answer.
    if (!now.keys) {
      if (e.repeat && /^(Numpad)?Enter$|^Space$/.test(e.code)) e.preventDefault();
      return;
    }
    // The browser's own shortcuts go on working.
    if (e.metaKey || !e.code || e.repeat || /^(Meta|OS)/.test(e.code)) return;
    e.preventDefault();
    now.end(/^(Delete|Backspace)$/.test(e.code) ? 'clear' : e.code);
  },
  true,
);
/** A controller's button; true when the dialog had it. */
export function pad(input, down, again) {
  if (!now) return false;
  if (!down) return true;
  if (way(input)) steer(el, way(input));
  else if (again) return true;
  else if (input === 'b1') now.end(now.answer);
  else if (input === 'b0') document.activeElement?.closest('#ask button')?.click();
  return true;
}
