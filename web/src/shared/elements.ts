import { $$ } from './dom.ts';

type EventHandlers = {
  [K in keyof GlobalEventHandlers as K extends `on${string}` ? K : never]?: GlobalEventHandlers[K];
};
type AttributeValue = string | number | boolean | null | undefined;
export type Props = EventHandlers & {
  className?: string;
  style?: string | Partial<CSSStyleDeclaration>;
  dataset?: Record<string, string | number | undefined>;
} & Record<string, AttributeValue | object>;
export type Child = Node | string | number | null | undefined | false | Child[];
type ElementForTag<Tag extends string> = Tag extends keyof HTMLElementTagNameMap
  ? HTMLElementTagNameMap[Tag]
  : HTMLElement;
type ElementForSelector<Selector extends string> = Selector extends `${infer Tag}.${string}`
  ? ElementForTag<Tag>
  : ElementForTag<Selector>;

const TOOLBAR_ICONS: Record<string, string> = {
  games: 'M3 3h7v7H3z M14 3h7v7h-7z M14 14h7v7h-7z M3 14h7v7H3z',
  time: 'M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l3 2',
  maker:
    'M15 21v-2a5 5 0 0 0-5-5H8a5 5 0 0 0-5 5v2M9 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 1 0 0 7M16 3a3.5 3.5 0 0 1 0 7m1 4q4 1 4 6',
  sources: 'M3 6q0-3 9-3t9 3v12q0 3-9 3t-9-3z M3 6q0 3 9 3t9-3M3 12q0 3 9 3t9-3',
  menu: 'M3 6h18M3 12h18M3 18h18',
  search: 'M10.5 18a7.5 7.5 0 1 0 0-15 7.5 7.5 0 1 0 0 15M16 16l5 5',
  plus: 'M12 4v16M4 12h16',
  play: 'M6 4q0-2 2-1l13 8q1.5 1 0 2L8 21q-2 1-2-1z',
  muted: 'M11 4 5.5 9H2v6h3.5l5.5 5z M16 10l5 5m0-5-5 5',
  loud: 'M11 4 5.5 9H2v6h3.5l5.5 5z M15.5 9a4 4 0 0 1 0 6M18.5 6a8 8 0 0 1 0 12',
  prev: 'M14 5l-7 7 7 7',
  next: 'M10 5l7 7-7 7',
  close: 'M5 5l14 14M19 5 5 19',
  retry: 'M4 12a8 8 0 1 0 2.5-5.8M4 4v5h5',
  pause: 'M7 4h3v16H7z M14 4h3v16h-3z',
  keep: 'M6 3h12v18l-6-4-6 4z',
  tune: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4v6M9 14v6',
  full: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  small: 'M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5',
  keypad:
    'M4 4h4v4H4z M10 4h4v4h-4z M16 4h4v4h-4z M4 10h4v4H4z M10 10h4v4h-4z M16 10h4v4h-4z M4 16h4v4H4z M10 16h4v4h-4z M16 16h4v4h-4z',
  type: 'M2.5 6h19v12h-19z M5.8 9.300h.4M9.900 9.300h.4M14 9.300h.4M18 9.300h.4M5.800 12h.4M9.900 12h.4M14 12h.4M18 12h.4M8 15h8',
  file: 'M6 3h8l4 4v14H6z M14 3v4h4',
  folder: 'M3 6h6l2 2h10v11H3z',
  link: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1',
  bin: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 1 0 0 6M19 12l2-1-1-3-2 .3-1.5-1.5L16.8 5 14 4l-1 2h-2l-1-2-3 1 .3 2L5.8 8.5 4 8.2 3 11l2 1v0l-2 1 1 3 2-.3 1.5 1.5L7.2 19l2.8 1 1-2h2l1 2 3-1-.3-2 1.5-1.5 2 .3 1-3z',
};

export const targetOf = (e: Event): Element | undefined => (e.target instanceof Element ? e.target : undefined);

function appendChildren(el: HTMLElement, children: Child[]) {
  for (const child of children) {
    if (Array.isArray(child)) appendChildren(el, child);
    else if (child != null && child !== false) el.append(typeof child === 'number' ? String(child) : child);
  }
}

const isPropertyOf = (el: HTMLElement, name: string, value: unknown) =>
  name.startsWith('on') || (name in el && !name.includes('-') && typeof value !== 'string');

export function h<Selector extends string>(
  tagAndClasses: Selector,
  props?: Props | null,
  ...children: Child[]
): ElementForSelector<Selector>;
export function h(tagAndClasses: string, props?: Props | null, ...children: Child[]): HTMLElement {
  const [tag, ...classes] = tagAndClasses.split('.');
  const el = document.createElement(tag || 'div');
  if (classes.length) el.className = classes.join(' ');
  for (const [name, value] of Object.entries(props ?? {})) {
    if (value == null || value === false) continue;
    if (name === 'className') el.className = String(value);
    else if (name === 'style' && typeof value === 'object') Object.assign(el.style, value);
    else if (name === 'dataset') Object.assign(el.dataset, value);
    else if (isPropertyOf(el, name, value)) Reflect.set(el, name, value);
    else if (typeof value !== 'object') el.setAttribute(name, value === true ? '' : String(value));
  }
  appendChildren(el, children);
  return el;
}

export function setIcon<E extends HTMLElement>(el: E, name = el.dataset.i ?? ''): E {
  el.dataset.i = name;
  el.querySelector(':scope > svg.i')?.remove();
  const fill = name === 'play' ? 'currentColor' : 'none';
  el.insertAdjacentHTML(
    'afterbegin',
    `<svg class="i" aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.8" fill="${fill}"><path d="${TOOLBAR_ICONS[name] ?? ''}"/></svg>`,
  );
  return el;
}
export const setIcons = (root: ParentNode = document): void => {
  for (const el of $$('[data-i]', root)) setIcon(el);
};

export const formatSize = (bytes: number): string =>
  bytes > 1e6 ? (bytes / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB';

export function formatAge(timestamp: number): string {
  const seconds = (Date.now() - timestamp) / 1000;
  if (seconds < 90) return 'just now';
  if (seconds < 5400) return `${Math.round(seconds / 60)} minutes ago`;
  if (seconds < 129600) return `${Math.round(seconds / 3600)} hours ago`;
  if (seconds < 864000) return `${Math.round(seconds / 86400)} days ago`;
  return new Date(timestamp).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export const transitionEnd = (el: Element, transitionMs: number): Promise<void> =>
  new Promise((resolve) => {
    if (!transitionMs) {
      resolve();
      return;
    }
    const end = (e?: Event) => {
      if (e && e.target !== el) return;
      clearTimeout(timeout);
      el.removeEventListener('transitionend', end);
      resolve();
    };
    const timeout = setTimeout(end, transitionMs + 80);
    el.addEventListener('transitionend', end);
  });
