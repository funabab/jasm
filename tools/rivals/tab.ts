declare global {
  var gameCanvas: (selector: string) => HTMLCanvasElement | undefined;
  var keepWebglPictures: () => void;
}

export interface PlayerSettings {
  swift?: boolean;
  look?: string;
}
export type Area = [x: number, y: number, width: number, height: number];
export type GamePlace = [canvasSelector: string, gameArea: Area | undefined];

export interface Tab {
  on(event: 'console', listen: (message: { text(): string }) => void): unknown;
  on(event: 'pageerror', listen: (error: Error) => void): unknown;
  waitForTimeout(ms: number): Promise<unknown>;
  evaluate<R>(run: () => R | Promise<R>): Promise<R>;
  evaluate<R>(run: (argument: string) => R | Promise<R>, argument: string): Promise<R>;
  evaluate<R>(run: (argument: number) => R | Promise<R>, argument: number): Promise<R>;
  evaluate<R>(run: (argument: PlayerSettings) => R | Promise<R>, argument: PlayerSettings): Promise<R>;
  addInitScript(run: (canvasSelector: string) => void, canvasSelector: string): Promise<unknown>;
  addInitScript(run: (place: GamePlace) => void, place: GamePlace): Promise<unknown>;
  goto(url: string, options?: { timeout?: number }): Promise<unknown>;
  reload(): Promise<unknown>;
  waitForFunction(run: () => unknown, argument?: null, options?: { timeout?: number }): Promise<unknown>;
  waitForSelector(selector: string, options?: { state?: 'visible'; timeout?: number }): Promise<unknown>;
  isVisible(selector: string): Promise<boolean>;
  $(selector: string): Promise<unknown>;
  $$eval<R>(selector: string, run: (elements: Element[]) => R): Promise<R>;
  getAttribute(selector: string, name: string): Promise<string | null>;
  click(selector: string): Promise<unknown>;
  selectOption(selector: string, value: string): Promise<unknown>;
  setInputFiles(selector: string, file: string): Promise<unknown>;
  screenshot(options: { path: string }): Promise<unknown>;
  keyboard: { down(key: string): Promise<unknown>; up(key: string): Promise<unknown> };
  mouse?: { click(x: number, y: number): Promise<unknown> };
}
export interface Cost {
  cpuSeconds: number;
  memory(processTypes?: string[]): number;
}
export interface LaunchedTab {
  readonly page: Tab;
  cost(): Promise<Cost>;
  close(): Promise<void>;
}
