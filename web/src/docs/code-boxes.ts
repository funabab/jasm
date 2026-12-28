import { isString } from '../shared/guards.ts';
import { $$ } from '../shared/dom.ts';
import { h } from '../shared/elements.ts';
import { localStore, readItem, writeItem } from '../emulator/storage/web-storage.ts';
import { copyFrom } from './copy.ts';

const CHOICE_KEYS = ['jasm.docs.framework', 'jasm.docs.package-manager', 'jasm.docs.way'];
const NAMES_OF_CHOICE = [['Vue', 'Svelte', 'Angular'], ['npm', 'pnpm', 'Yarn', 'Bun'], ['In a frame']];

interface TabGroup {
  names: string[];
  show(name: string): void;
}

const keyOfChoice = (names: readonly string[]) =>
  CHOICE_KEYS[NAMES_OF_CHOICE.findIndex((known) => known.some((name) => names.includes(name)))];

function createTabGroup(group: HTMLElement, id: number, onChoose: (name: string) => void): TabGroup {
  const figures = $$('figure', group);
  const names = figures.map((figure) => figure.dataset.tab ?? '');
  const tabs = names.map((name, i) =>
    h('button', { type: 'button', role: 'tab', id: `tab-${id}-${i}`, 'aria-controls': `code-${id}-${i}` }, name),
  );
  const show = (chosen: string) => {
    for (const [i, tab] of tabs.entries()) {
      const isChosen = names[i] === chosen;
      tab.setAttribute('aria-selected', String(isChosen));
      tab.tabIndex = isChosen ? 0 : -1;
      const figure = figures[i];
      if (figure) figure.hidden = !isChosen;
    }
  };
  for (const [i, figure] of figures.entries()) {
    figure.id = `code-${id}-${i}`;
    figure.setAttribute('role', 'tabpanel');
    figure.setAttribute('aria-labelledby', `tab-${id}-${i}`);
  }
  const bar = h('div.tab-bar', { role: 'tablist', 'aria-label': 'Versions of the code' }, tabs);
  bar.addEventListener('click', ({ target }) => {
    const name = target instanceof HTMLButtonElement && target.textContent;
    if (name) onChoose(name);
  });
  bar.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const now = tabs.findIndex((tab) => tab.tabIndex === 0);
    const next = tabs.at((now + step) % tabs.length);
    next?.focus();
    next?.click();
  });
  group.prepend(bar);
  show(names[0] ?? '');
  return { names, show };
}

function startTabs(): void {
  const groups: TabGroup[] = [];
  const choose = (name: string, within: TabGroup) => {
    const top = scrollY;
    const key = keyOfChoice(within.names);
    if (key) writeItem(localStore, key, name);
    for (const group of groups) if (group === within || (key && group.names.includes(name))) group.show(name);
    scrollTo({ top, behavior: 'instant' });
  };
  for (const [id, element] of $$('.tabs').entries()) {
    const group = createTabGroup(element, id, (name) => choose(name, group));
    groups.push(group);
    const key = keyOfChoice(group.names);
    const kept = key && readItem(localStore, key, isString);
    if (kept && group.names.includes(kept)) group.show(kept);
  }
}

function addCopyButtons(): void {
  for (const code of $$('.text pre')) {
    const box = h('div.code');
    code.replaceWith(box);
    const button = h('button.copy', { type: 'button' }, 'Copy');
    button.addEventListener('click', () => void copyFrom(button, () => code.textContent));
    box.append(code, button);
    code.tabIndex = 0;
  }
}

export function startCodeBoxes(): void {
  startTabs();
  addCopyButtons();
}
