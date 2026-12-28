import { focusedElement } from '../../shared/dom.ts';
import type { PhoneKey } from './keys.ts';
import { createButton, createElement, setAttributeIfChanged, setIfChanged } from './phone-screen-elements.ts';
import type { PhoneImages } from './phone-screen-elements.ts';
import { PhoneScreenEvent, TEXT_IS_FIXED, TEXT_IS_SECRET, TEXT_RULE_MASK, TextRule } from './phone-screen-state.ts';
import type { PhoneScreen, PhoneScreenItem } from './phone-screen-state.ts';

export interface ShownItem {
  root: HTMLElement;
  update(item: PhoneScreenItem): void;
  focusedPart?(): Element | undefined;
  textInput?: HTMLInputElement | HTMLTextAreaElement;
}

export interface ItemContext {
  screenKind: PhoneScreen['kind'];
  title: HTMLElement;
  images: PhoneImages;
  currentScreen(): PhoneScreen | undefined;
  hasLatestText(): boolean;
  send(what: number, item: number, value?: number, text?: string): void;
  tapKey(key: PhoneKey): void;
}

interface ItemParts {
  first: PhoneScreenItem;
  index: number;
  root: HTMLElement;
  label: HTMLLabelElement;
  context: ItemContext;
}
type ItemContent = Omit<ShownItem, 'root'>;

const ChoiceKind = { single: 1, multiple: 2, menu: 3, popUp: 4 } as const;
const DateMode = { date: 1, time: 2 } as const;
const PLACES = ['', 'left', 'right', 'center'];
const INPUT_MODES: Record<number, string> = {
  [TextRule.email]: 'email',
  [TextRule.numeric]: 'numeric',
  [TextRule.phone]: 'tel',
  [TextRule.url]: 'url',
  [TextRule.decimal]: 'decimal',
};
const ONE_LINE_RULES: number[] = [TextRule.numeric, TextRule.phone, TextRule.decimal];

const CONTENT_BUILDERS: Record<PhoneScreenItem['kind'], (parts: ItemParts) => ItemContent> = {
  text: createText,
  image: createImage,
  field: createField,
  choice: (parts) => (parts.first.type === ChoiceKind.popUp ? createPopUpChoice(parts) : createChoiceList(parts)),
  gauge: (parts) => (parts.first.live ? createSlider(parts) : createProgress(parts)),
  date: createDateInput,
  space: ({ root }) => ({
    update: ({ height = 0 }) => root.style.setProperty('--sh', String(Math.max(height, 0))),
  }),
};

export function createItem(first: PhoneScreenItem, index: number, context: ItemContext): ShownItem {
  const root = createElement('div', `ps-item is-${first.kind}`);
  const label = createElement('label', 'ps-label');
  root.append(label);
  const parts: ItemParts = { first, index, root, label, context };
  const { update, ...content } = (CONTENT_BUILDERS[first.kind] ?? CONTENT_BUILDERS.space)(parts);
  const updateCommands = createCommandRow(parts);
  return {
    ...content,
    root,
    update(item) {
      if (item.kind !== 'space') updateLabel(parts, item);
      update(item);
      updateCommands?.(item);
    },
  };
}

function updateLabel({ root, label }: ItemParts, item: PhoneScreenItem) {
  setIfChanged(label, 'textContent', item.label ?? '');
  label.hidden = !item.label;
  root.dataset.place = PLACES[item.place ?? 0];
}

let labelledInputs = 0;
function connectLabel({ label }: ItemParts, input: HTMLElement) {
  input.id = label.htmlFor = `ps-${++labelledInputs}`;
}

function sendFocusOnce({ index, context }: ItemParts) {
  if (context.currentScreen()?.focus !== index) context.send(PhoneScreenEvent.focus, index);
}

const sendFirstCommand =
  ({ index, context }: ItemParts) =>
  () =>
    context.send(PhoneScreenEvent.command, index, 0);

function createText(parts: ItemParts): ItemContent {
  const isPressable = !!parts.first.commands;
  const text = isPressable ? createButton('ps-text', sendFirstCommand(parts)) : createElement('p', 'ps-text');
  parts.root.append(text);
  return {
    update({ text: content, commands }) {
      const shownText = content || (isPressable ? commands?.[0] : '');
      setIfChanged(text, 'textContent', shownText ?? '');
      text.hidden = !content && !isPressable;
    },
  };
}

function createImage(parts: ItemParts): ItemContent {
  const box = parts.first.commands
    ? createButton('ps-picture', sendFirstCommand(parts))
    : createElement('div', 'ps-picture');
  parts.root.append(box);
  return { update: ({ image }) => parts.context.images.showIn(box, image) };
}

function createField(parts: ItemParts): ItemContent {
  const { root, index, context } = parts;
  const { rule: flags = 0 } = parts.first;
  const rule = flags & TEXT_RULE_MASK;
  const isSecret = !!(flags & TEXT_IS_SECRET);
  const hasManyLines = context.screenKind === 'text' && !isSecret && !ONE_LINE_RULES.includes(rule);
  const input = hasManyLines ? createElement('textarea', 'ps-entry') : createElement('input', 'ps-entry');
  connectLabel(parts, input);
  if (input instanceof HTMLInputElement) input.type = isSecret ? 'password' : 'text';
  const inputMode = INPUT_MODES[rule];
  if (inputMode) input.inputMode = inputMode;
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.enterKeyHint = 'done';
  input.readOnly = !!(flags & TEXT_IS_FIXED);
  if (rule) input.autocapitalize = 'off';
  let isComposing = false;
  input.addEventListener('compositionstart', () => {
    isComposing = true;
  });
  input.addEventListener('compositionend', () => {
    isComposing = false;
  });
  input.addEventListener('focus', () => sendFocusOnce(parts));
  input.addEventListener('input', () => context.send(PhoneScreenEvent.text, index, 0, input.value));
  if (!hasManyLines) leaveLineWithKeys(input, context);
  root.append(input);
  return {
    textInput: input,
    update({ max = 0, text = '' }) {
      if (context.screenKind === 'text') input.setAttribute('aria-label', context.title.textContent);
      setIfChanged(input, 'maxLength', max);
      if (context.hasLatestText() && !isComposing) setIfChanged(input, 'value', text);
    },
  };
}

function leaveLineWithKeys(input: HTMLElement, context: ItemContext) {
  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      context.tapKey(e.key === 'ArrowUp' ? 'up' : 'down');
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      input.blur();
    }
  });
}

function createPopUpChoice(parts: ItemParts): ItemContent {
  const { root, index, context } = parts;
  const select = createElement('select', 'ps-entry');
  connectLabel(parts, select);
  select.onchange = () => context.send(PhoneScreenEvent.pick, index, select.selectedIndex);
  select.onfocus = () => sendFocusOnce(parts);
  root.append(select);
  return {
    update({ rows = [] }) {
      const haveChanged =
        select.options.length !== rows.length || rows.some((row, i) => select.options[i]?.text !== row.text);
      if (haveChanged) select.replaceChildren(...rows.map((row) => new Option(row.text)));
      setIfChanged(
        select,
        'selectedIndex',
        rows.findIndex((row) => row.on),
      );
    },
  };
}

function createChoiceList({ first, root, index, context }: ItemParts): ItemContent {
  const { type } = first;
  const isMenu = type === ChoiceKind.menu;
  const isSingle = type === ChoiceKind.single;
  const list = createElement('div', 'ps-rows');
  list.setAttribute('role', isMenu ? 'list' : isSingle ? 'radiogroup' : 'group');
  root.append(list);
  const shownRows: { button: HTMLButtonElement; picture: HTMLElement; text: HTMLElement }[] = [];
  let focusedRow = -1;

  const pressRow = (row: number) => {
    const isPicked = context.currentScreen()?.items?.[index]?.rows?.[row]?.on;
    const isTurnedOff = type === ChoiceKind.multiple && isPicked;
    context.send(isTurnedOff ? PhoneScreenEvent.unpick : PhoneScreenEvent.pick, index, row);
  };
  const addRow = (row: number) => {
    const picture = createElement('span', 'ps-picture');
    const text = createElement('span');
    const mark = isMenu ? null : createElement('i');
    const button = createButton('ps-row', () => pressRow(row), mark, picture, text);
    list.append(button);
    shownRows.push({ button, picture, text });
  };

  return {
    focusedPart: () => shownRows[focusedRow]?.button,
    update(item) {
      const { rows = [] } = item;
      focusedRow = item.row ?? -1;
      if (item.label) list.setAttribute('aria-label', item.label);
      while (shownRows.length > rows.length) shownRows.pop()?.button.remove();
      while (shownRows.length < rows.length) addRow(shownRows.length);
      for (const [i, { button, picture, text }] of shownRows.entries()) {
        const row = rows[i] ?? {};
        setIfChanged(text, 'textContent', row.text ?? '');
        context.images.showIn(picture, row.image);
        button.classList.toggle('at', i === focusedRow);
        if (isMenu) continue;
        setAttributeIfChanged(button, 'role', isSingle ? 'radio' : 'checkbox');
        setAttributeIfChanged(button, 'aria-checked', row.on ? 'true' : 'false');
      }
    },
  };
}

function createSlider(parts: ItemParts): ItemContent {
  const { root, index, context } = parts;
  const slider = createElement('input', 'ps-range');
  slider.type = 'range';
  connectLabel(parts, slider);
  slider.oninput = () => context.send(PhoneScreenEvent.gauge, index, +slider.value);
  root.append(slider);
  return {
    update({ max = 0, value = 0 }) {
      setIfChanged(slider, 'max', String(max));
      if (focusedElement() !== slider || +slider.value !== value) setIfChanged(slider, 'value', String(value));
      slider.style.setProperty('--v', String(max > 0 ? value / max : 0));
    },
  };
}

function createProgress({ root }: ItemParts): ItemContent {
  const progress = createElement('progress', 'ps-progress');
  root.append(progress);
  return {
    update({ max = 0, value = 0 }) {
      if (max > 0) {
        progress.max = max;
        progress.value = value;
      } else progress.removeAttribute('value');
    },
  };
}

const twoDigits = (value: number) => String(value).padStart(2, '0');

function toInputValue(time: number | undefined, mode: number | undefined): string {
  if (time == null) return '';
  const moment = new Date(time);
  const day = `${moment.getFullYear()}-${twoDigits(moment.getMonth() + 1)}-${twoDigits(moment.getDate())}`;
  const clock = `${twoDigits(moment.getHours())}:${twoDigits(moment.getMinutes())}`;
  if (mode === DateMode.date) return day;
  return mode === DateMode.time ? clock : `${day}T${clock}`;
}

function toLocalTime(value: string, mode: number | undefined): string {
  if (mode === DateMode.time) return `1970-01-01T${value}`;
  return mode === DateMode.date ? `${value}T00:00` : value;
}

function createDateInput(parts: ItemParts): ItemContent {
  const { root, index, context } = parts;
  const { mode } = parts.first;
  const input = createElement('input', 'ps-entry');
  input.type = mode === DateMode.date ? 'date' : mode === DateMode.time ? 'time' : 'datetime-local';
  connectLabel(parts, input);
  input.onfocus = () => sendFocusOnce(parts);
  input.onchange = () => {
    const time = Date.parse(toLocalTime(input.value, mode));
    if (!Number.isNaN(time)) context.send(PhoneScreenEvent.date, index, time);
  };
  root.append(input);
  return { update: ({ time }) => setIfChanged(input, 'value', toInputValue(time, mode)) };
}

function createCommandRow({ first, index, root, context }: ItemParts): ShownItem['update'] | null {
  const isItselfTheFirstCommand = first.kind === 'text' || first.kind === 'image';
  const firstShown = isItselfTheFirstCommand ? 1 : 0;
  const shownCommands = (first.commands ?? []).slice(firstShown);
  if (!shownCommands.length) return null;
  const buttons = shownCommands.map((_, i) =>
    createButton('', () => context.send(PhoneScreenEvent.command, index, firstShown + i)),
  );
  root.append(createElement('div', 'ps-more', ...buttons));
  return ({ commands = [] }) => {
    for (const [i, button] of buttons.entries()) {
      const command = commands[firstShown + i];
      if (command !== undefined) setIfChanged(button, 'textContent', command);
    }
  };
}
