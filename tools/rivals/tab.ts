// What the tools here do with a page: one of Playwright's in a Chrome on this computer, or the tab of a phone (phone.ts).

declare global {
  // chrome.ts has them in every page, before anything else runs there.
  /** The game's canvas, inside closed shadow roots too. */
  var gameCanvas: (view: string) => HTMLCanvasElement | undefined;
  /** A picture drawn with WebGL is gone by the time anyone looks, unless this was called before. */
  var keepPictures: () => void;
}
/** What of our own player's settings a measurement asks for. */
export interface Taste {
  swift?: boolean;
  look?: string;
}
/** Where a game is seen: the canvas, and the part of it (x, y, width, height) if that is not the whole. */
export type Part = [number, number, number, number];
export type Place = [view: string, part: Part | undefined];
export interface Tab {
  on(what: 'console', f: (m: { text(): string }) => void): unknown;
  on(what: 'pageerror', f: (e: Error) => void): unknown;
  waitForTimeout(ms: number): Promise<unknown>;
  evaluate<R>(f: () => R | Promise<R>): Promise<R>;
  // One line for each kind of thing handed over: written once for all of them, Playwright's own page would not fit.
  evaluate<R>(f: (a: string) => R | Promise<R>, a: string): Promise<R>;
  evaluate<R>(f: (a: number) => R | Promise<R>, a: number): Promise<R>;
  evaluate<R>(f: (a: Taste) => R | Promise<R>, a: Taste): Promise<R>;
  addInitScript(f: (view: string) => void, view: string): Promise<unknown>;
  addInitScript(f: (at: Place) => void, at: Place): Promise<unknown>;
  goto(url: string, o?: { timeout?: number }): Promise<unknown>;
  reload(): Promise<unknown>;
  waitForFunction(f: () => unknown, a?: null, o?: { timeout?: number }): Promise<unknown>;
  waitForSelector(q: string, o?: { state?: 'visible'; timeout?: number }): Promise<unknown>;
  isVisible(q: string): Promise<boolean>;
  $(q: string): Promise<unknown>;
  $$eval<R>(q: string, f: (all: Element[]) => R): Promise<R>;
  getAttribute(q: string, name: string): Promise<string | null>;
  click(q: string): Promise<unknown>;
  selectOption(q: string, value: string): Promise<unknown>;
  setInputFiles(q: string, file: string): Promise<unknown>;
  screenshot(o: { path: string }): Promise<unknown>;
  keyboard: { down(k: string): Promise<unknown>; up(k: string): Promise<unknown> };
  // A phone has neither.
  mouse?: { click(x: number, y: number): Promise<unknown> };
  waitForEvent?(what: 'filechooser'): Promise<{ setFiles(file: string): Promise<unknown> }>;
}
/** Processor seconds used so far and megabytes held: by the whole browser, or by its processes of these `types`. */
export interface Cost {
  cpu: number;
  memory(types?: string[]): number;
}
/** The page of one measurement and what it costs. */
export interface Launched {
  readonly page: Tab;
  cost(): Promise<Cost>;
  close(): Promise<void>;
}
