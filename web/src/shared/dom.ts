// Finding what is on a page. Apart from play/ui.ts, so that the landing page can begin without the rest of that.

/** The first element that fits, or null. */
export const find = (q: string, root: ParentNode = document): HTMLElement | null => root.querySelector<HTMLElement>(q);
/** The first element that fits. One that has to be there: without it the page is broken, and this says so. */
export function $(q: string, root: ParentNode = document): HTMLElement {
  const el = find(q, root);
  if (!el) throw new Error(`there is no ${q}`);
  return el;
}
/** The same for one of a certain kind: `one(HTMLInputElement, '#name')`. */
export function one<E extends Element>(Kind: new () => E, q: string, root: ParentNode = document): E {
  const el = root.querySelector(q);
  if (!(el instanceof Kind)) throw new Error(`there is no ${q}`);
  return el;
}
export const $$ = (q: string, root: ParentNode = document): HTMLElement[] => [...root.querySelectorAll<HTMLElement>(q)];
