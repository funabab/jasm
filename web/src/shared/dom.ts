export const findElement = (selector: string, root: ParentNode = document): HTMLElement | null =>
  root.querySelector<HTMLElement>(selector);

export function $(selector: string, root: ParentNode = document): HTMLElement {
  const el = findElement(selector, root);
  if (!el) throw new Error(`there is no ${selector}`);
  return el;
}

export function getElementOf<E extends Element>(Kind: new () => E, selector: string, root: ParentNode = document): E {
  const el = root.querySelector(selector);
  if (!(el instanceof Kind)) throw new Error(`there is no ${selector}`);
  return el;
}

export const $$ = (selector: string, root: ParentNode = document): HTMLElement[] => [
  ...root.querySelectorAll<HTMLElement>(selector),
];
