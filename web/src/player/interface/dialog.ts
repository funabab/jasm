import { createButtonHint } from '../../shared/button-marks.ts';
import { dissolve } from '../../shared/dither.ts';
import { $, $$, getElementOf } from '../../shared/dom.ts';
import { h } from '../../shared/elements.ts';
import type { Child } from '../../shared/elements.ts';
import { reducedMotion } from '../../shared/media-queries.ts';
import { directionOf, moveFocus } from '../../shared/focus-navigation.ts';

type Answer = string | boolean | null;
type Choice<T extends Answer> = readonly [label: string, value: T | (() => T), face?: 'lit' | 'grave'];
interface DialogText {
  title: Child;
  text?: string | string[];
}
export interface FormOptions<T extends Answer> extends DialogText {
  body?: Child;
  choices: Choice<T>[];
  startsLocked?: boolean;
  initialFocus?: HTMLElement;
}
interface DialogOptions<T extends Answer> extends FormOptions<T> {
  role: 'dialog' | 'alertdialog';
  answerWhenDismissed: T;
  answerOfKey?: (code: string) => T;
  onOpen?: (dialog: OpenDialog, answer: (value: T) => void) => void;
}
interface OpenDialog {
  dismiss(): void;
  takeKey?: (code: string) => void;
}
export interface Form<T extends Answer> extends Promise<T | null> {
  end(value: T | null): void;
  unlock(): void;
}

const DIALOG_APPEARS_MS = 200;

const el = getElementOf(HTMLDialogElement, '#ask');
let queue: Promise<unknown> = Promise.resolve();
let current: OpenDialog | null = null;

export const isDialogOpen = (): boolean => !!current;

function createChoiceButton<T extends Answer>(
  [label, value, face]: Choice<T>,
  controllerButton: 'b0' | 'b1' | null,
  isLocked: boolean,
  choose: (value: T) => void,
) {
  return h(
    `button.key${face ? `.${face}` : ''}`,
    {
      type: 'button',
      disabled: isLocked,
      onclick: () => choose(typeof value === 'function' ? value() : value),
    },
    controllerButton && createButtonHint(controllerButton),
    h('span', null, label),
  );
}

function showDialog<T extends Answer>(options: DialogOptions<T>, answer: (value: T) => void) {
  const { role, title, text, body, choices, startsLocked, initialFocus, answerWhenDismissed, answerOfKey, onOpen } =
    options;
  const end = (value: T) => {
    current = null;
    el.close();
    answer(value);
  };
  const dialog: OpenDialog = {
    dismiss: () => end(answerWhenDismissed),
    takeKey: answerOfKey && ((code) => end(answerOfKey(code))),
  };
  current = dialog;
  const buttons = choices.map((choice, i) => {
    const [, value, face] = choice;
    const isWayBack = choices.length > 1 || (value === null && face !== 'lit');
    return createChoiceButton(
      choice,
      i ? null : isWayBack ? 'b1' : 'b0',
      !!startsLocked && face === 'lit',
      (chosen) => {
        if (current === dialog) end(chosen);
      },
    );
  });
  const paragraphs = [text].flat().map((paragraph) => paragraph && h('p', null, paragraph));
  el.setAttribute('role', role);
  el.replaceChildren(
    h(
      'div.ask-in',
      null,
      h('h2', { id: 'ask-title', tabindex: '-1' }, title),
      h('div.ask-text', { id: 'ask-text' }, paragraphs, body),
      h('div.ask-acts', null, buttons),
    ),
  );
  el.showModal();
  dissolve(el, true, reducedMotion.matches ? 0 : DIALOG_APPEARS_MS);
  (initialFocus ?? $(answerOfKey ? 'h2' : '.ask-acts button', el)).focus();
  onOpen?.(dialog, end);
}

function openInTurn<T extends Answer>(options: DialogOptions<T>): Promise<T> {
  const answered = queue.then(() => new Promise<T>((answer) => showDialog(options, answer)));
  queue = answered.catch(() => {});
  return answered;
}

export const ask = ({
  title,
  text,
  yes,
  no = 'Cancel',
  isDestructive,
}: DialogText & { yes: string; no?: string; isDestructive?: boolean }): Promise<boolean> =>
  openInTurn<boolean>({
    role: 'alertdialog',
    title,
    text,
    choices: [
      [no, false],
      [yes, true, isDestructive ? 'grave' : 'lit'],
    ],
    answerWhenDismissed: false,
  });

export const tell = ({ title, text }: DialogText): Promise<null> =>
  openInTurn({ role: 'alertdialog', title, text, choices: [['OK', null, 'lit']], answerWhenDismissed: null });

export const askForKey = ({ title, text, canClear }: DialogText & { canClear?: boolean }): Promise<string | null> =>
  openInTurn<string | null>({
    role: 'dialog',
    title,
    text,
    choices: [['Cancel', null], ...(canClear ? [['Clear', 'clear'] as const] : [])],
    answerWhenDismissed: null,
    answerOfKey: (code) => (/^(Delete|Backspace)$/.test(code) ? 'clear' : code),
  });

export function openForm<T extends Answer>(options: FormOptions<T>): Form<T> {
  let opened: { dialog: OpenDialog; answer: (value: T | null) => void } | undefined;
  let answerBeforeOpening: [T | null] | undefined;
  let isUnlocked = !options.startsLocked;

  const unlock = () => {
    isUnlocked = true;
    if (!opened || current !== opened.dialog) return;
    for (const button of $$('.ask-acts button', el)) if (button instanceof HTMLButtonElement) button.disabled = false;
  };
  const end = (value: T | null) => {
    if (!opened) answerBeforeOpening = [value];
    else if (current === opened.dialog) opened.answer(value);
  };
  const answered = openInTurn<T | null>({
    ...options,
    role: 'dialog',
    answerWhenDismissed: null,
    onOpen(dialog, answer) {
      opened = { dialog, answer };
      if (answerBeforeOpening) answer(answerBeforeOpening[0]);
      else if (isUnlocked) unlock();
    },
  });
  return Object.assign(answered, { end, unlock });
}

export function handleDialogInput(input: string, isDown: boolean, isRepeat = false): boolean {
  if (!current) return false;
  if (!isDown) return true;
  const direction = directionOf(input);
  if (direction) moveFocus(el, direction);
  else if (isRepeat) return true;
  else if (input === 'b1') current.dismiss();
  else if (input === 'b0') document.activeElement?.closest<HTMLElement>('#ask button')?.click();
  return true;
}

function handleKeyBeforePage(e: KeyboardEvent) {
  if (!current) return;
  e.stopImmediatePropagation();
  if (e.code === 'Escape') {
    e.preventDefault();
    current.dismiss();
    return;
  }
  if (!current.takeKey) {
    const isHeldFromBefore = e.repeat && /^(Numpad)?Enter$|^Space$/.test(e.code);
    if (isHeldFromBefore) e.preventDefault();
    return;
  }
  const belongsToBrowser = e.metaKey || !e.code || /^(Meta|OS)/.test(e.code);
  if (belongsToBrowser || e.repeat) return;
  e.preventDefault();
  current.takeKey(e.code);
}

el.addEventListener('close', () => {
  const isNextDialogOpen = el.open;
  if (!isNextDialogOpen) current?.dismiss();
});
el.addEventListener('click', (e) => {
  if (e.target === el) current?.dismiss();
});
addEventListener('keydown', handleKeyBeforePage, true);
