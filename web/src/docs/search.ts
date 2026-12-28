import { $, getElementOf } from '../shared/dom.ts';
import { h } from '../shared/elements.ts';
import type { Search, SearchSection } from './search-index.ts';

const WORDS_BEFORE_HIT = 40;
const LENGTH_OF_PART = 130;
const SITE_ROOT = import.meta.env.BASE_URL;

function partWith(words: string, text: string): string {
  const firstWord = words.split(/\s+/)[0]?.toLowerCase() ?? '';
  const hit = Math.max(0, text.toLowerCase().indexOf(firstWord) - WORDS_BEFORE_HIT);
  const start = hit ? text.indexOf(' ', hit) + 1 : 0;
  const part = text.slice(start, start + LENGTH_OF_PART);
  return `${start ? '… ' : ''}${part}${start + LENGTH_OF_PART < text.length ? ' …' : ''}`;
}

const loadSearch = async (): Promise<Search> =>
  (await import('./search-index.ts')).loadSearch(`${SITE_ROOT}docs/search.json`);

export function startSearch(openButton: HTMLElement): void {
  const dialog = getElementOf(HTMLDialogElement, '#search');
  const field = getElementOf(HTMLInputElement, 'input', dialog);
  const list = $('#found', dialog);
  const notice = $('.search-notice', dialog);
  let search: Promise<Search> | undefined;
  let marked = 0;

  const say = (text: string) => {
    notice.textContent = text;
    notice.hidden = !text;
  };

  function mark(place: number) {
    const rows = [...list.children];
    marked = Math.min(Math.max(0, place), rows.length - 1);
    for (const [i, row] of rows.entries()) row.setAttribute('aria-selected', String(i === marked));
    rows[marked]?.scrollIntoView({ block: 'nearest' });
    if (rows.length) field.setAttribute('aria-activedescendant', `found-${marked}`);
    else field.removeAttribute('aria-activedescendant');
  }

  const createRow = (words: string, { page, heading, address, text }: SearchSection, i: number) =>
    h(
      'li',
      { id: `found-${i}`, role: 'option' },
      h(
        'a',
        { href: SITE_ROOT + address, tabindex: '-1' },
        h('b', null, heading || page),
        heading && h('i', null, page),
        h('span', null, partWith(words, text)),
      ),
    );

  async function find() {
    const words = field.value.trim();
    let found: SearchSection[] = [];
    try {
      search ??= loadSearch();
      const ask = await search;
      if (words !== field.value.trim()) return;
      found = words ? ask(words) : [];
      say(words && !found.length ? `Nothing in the docs has “${words}”.` : '');
    } catch {
      search = undefined;
      say('The search could not be loaded. Check your connection, then type again.');
    }
    list.replaceChildren(...found.map((section, i) => createRow(words, section, i)));
    field.setAttribute('aria-expanded', String(found.length > 0));
    list.scrollTop = 0;
    mark(0);
  }

  function open() {
    if (dialog.open) return;
    dialog.showModal();
    field.select();
    void find();
  }

  openButton.addEventListener('click', open);
  field.addEventListener('input', () => void find());
  field.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') mark(marked + 1);
    else if (e.key === 'ArrowUp') mark(marked - 1);
    else if (e.key === 'Escape') dialog.close();
    else if (e.key === 'Enter') list.children[marked]?.querySelector('a')?.click();
    else return;
    e.preventDefault();
  });
  list.addEventListener('pointermove', ({ target }) => {
    const row = target instanceof Element && target.closest('li');
    const place = row ? [...list.children].indexOf(row) : marked;
    if (place !== marked) mark(place);
  });
  dialog.addEventListener('click', ({ target }) => {
    const isLink = target instanceof Element && target.closest('a');
    if (target === dialog || isLink) dialog.close();
  });
  addEventListener('keydown', (e) => {
    const isTyping =
      e.target instanceof HTMLElement && !!e.target.closest('input, textarea, select, .jasm, [contenteditable]');
    const isAsked = (e.key === '/' && !isTyping) || (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey));
    if (!isAsked || (e.key === '/' && (e.metaKey || e.ctrlKey || e.altKey))) return;
    e.preventDefault();
    open();
  });
}
