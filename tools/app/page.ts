// What the checks have at hand inside a page. `inside` runs there before anything else does.

declare global {
  /** The element `q` stands for. Without one it fails, and says which was missing. */
  function el(q: string): HTMLElement;
  function el<T extends Element>(q: string, kind: new () => T): T;
  /** All elements `q` stands for. */
  function els(q: string): HTMLElement[];
  function els<T extends Element>(q: string, kind: new () => T): T[];
  /** What has the focus. */
  function focused(): HTMLElement;
  /** A controller whose buttons all are up. */
  function newPad(id: string): Pad;
  /** What the browser answers to whoever asks for the controllers from now on. */
  function playPads(all: () => readonly Pad[]): void;
}
/** As much of a `Gamepad` as the site looks at. */
export interface Pad {
  id: string;
  index: number;
  connected: boolean;
  mapping: GamepadMappingType;
  axes: number[];
  buttons: { pressed: boolean; value: number }[];
}

export function inside(): void {
  const is = <T extends Element>(e: Element | null, q: string, kind: new () => T): T => {
    if (e instanceof kind) return e;
    throw new Error(e ? `${q} is a ${e.tagName}` : `there is no ${q}`);
  };
  Object.assign(globalThis, {
    el: (q: string, kind: new () => Element = HTMLElement) => is(document.querySelector(q), q, kind),
    els: (q: string, kind: new () => Element = HTMLElement) =>
      [...document.querySelectorAll(q)].map((e) => is(e, q, kind)),
    focused: () => is(document.activeElement, 'focus', HTMLElement),
    playPads: (all: () => readonly Pad[]) =>
      Object.defineProperty(navigator, 'getGamepads', { value: all, configurable: true, writable: true }),
    newPad: (id: string): Pad => ({
      id,
      index: 0,
      connected: true,
      mapping: 'standard',
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
    }),
  });
}
