declare global {
  function el(selector: string): HTMLElement;
  function el<T extends Element>(selector: string, kind: new () => T): T;
  function els(selector: string): HTMLElement[];
  function els<T extends Element>(selector: string, kind: new () => T): T[];
  function focused(): HTMLElement;
}

export function installPageHelpers(): void {
  const expectKind = <T extends Element>(element: Element | null, selector: string, kind: new () => T): T => {
    if (element instanceof kind) return element;
    throw new Error(element ? `${selector} is a ${element.tagName}` : `there is no ${selector}`);
  };
  Object.assign(globalThis, {
    el: (selector: string, kind: new () => Element = HTMLElement) =>
      expectKind(document.querySelector(selector), selector, kind),
    els: (selector: string, kind: new () => Element = HTMLElement) =>
      [...document.querySelectorAll(selector)].map((element) => expectKind(element, selector, kind)),
    focused: () => expectKind(document.activeElement, 'focus', HTMLElement),
  });
}

export function unplugRealControllers(): void {
  Object.defineProperty(navigator, 'getGamepads', { value: () => [], configurable: true });
}
