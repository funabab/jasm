import type { BrowserContext, Page } from 'playwright-core';

export interface FakePad {
  id: string;
  index: number;
  connected: boolean;
  mapping: GamepadMappingType;
  axes: number[];
  buttons: { pressed: boolean; value: number }[];
  vibrationActuator: { playEffect(kind: string, effect: GamepadEffectParameters): Promise<void> };
}

declare global {
  var fakePad: FakePad;
  var isPadPluggedIn: boolean;
  var timesPadWasRead: number;
  var rumbledMs: number;
}

export const BUTTON = {
  A: 0,
  B: 1,
  X: 2,
  Y: 3,
  R1: 5,
  MENU: 9,
  UP: 12,
  DOWN: 13,
  LEFT: 14,
  RIGHT: 15,
  HOME: 16,
} as const;
type ButtonNumber = (typeof BUTTON)[keyof typeof BUTTON];

export class FakeController {
  readonly #page: Page;

  private constructor(page: Page) {
    this.#page = page;
  }

  static async bring(
    page: Page,
    context: BrowserContext,
    { isPluggedIn }: { isPluggedIn: boolean } = { isPluggedIn: true },
  ): Promise<FakeController> {
    await context.addInitScript((isPluggedIn) => {
      globalThis.fakePad = {
        id: 'Xbox',
        index: 0,
        connected: true,
        mapping: 'standard',
        axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
        vibrationActuator: {
          async playEffect(_kind, { duration }) {
            globalThis.rumbledMs = duration ?? 0;
          },
        },
      };
      globalThis.isPadPluggedIn = isPluggedIn;
      globalThis.timesPadWasRead = 0;
      const getGamepads = () => {
        timesPadWasRead++;
        return isPadPluggedIn ? [fakePad] : [];
      };
      Object.defineProperty(navigator, 'getGamepads', { value: getGamepads, configurable: true });
    }, isPluggedIn);
    return new FakeController(page);
  }

  async plugIn(id = 'Xbox'): Promise<void> {
    await this.#page.evaluate((id) => {
      fakePad.id = id;
      globalThis.isPadPluggedIn = true;
      dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: fakePad }));
    }, id);
  }

  async unplug(): Promise<void> {
    await this.#page.evaluate(() => {
      globalThis.isPadPluggedIn = false;
      dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: fakePad }));
    });
  }

  async press(...buttons: ButtonNumber[]): Promise<void> {
    for (const button of buttons) await this.hold(button, 0);
  }

  async hold(button: ButtonNumber, ms: number): Promise<void> {
    await this.setButton(button, true);
    if (ms) await this.#page.waitForTimeout(ms);
    await this.setButton(button, false);
  }

  async setButton(button: ButtonNumber, isDown: boolean): Promise<void> {
    await this.#page.evaluate(
      ({ button, isDown }) => {
        fakePad.buttons[button] = { pressed: isDown, value: +isDown };
      },
      { button, isDown },
    );
    await this.#untilRead();
  }

  async pushRightStick(x: number, y: number, ms = 0): Promise<void> {
    for (const [atX, atY] of [
      [x, y],
      [0, 0],
    ] as const) {
      await this.#page.evaluate(
        ({ atX, atY }) => {
          fakePad.axes = [0, 0, atX, atY];
        },
        { atX, atY },
      );
      await this.#untilRead();
      if (ms && atX) await this.#page.waitForTimeout(ms);
    }
  }

  async #untilRead(): Promise<void> {
    await this.#page.evaluate(async () => {
      const before = timesPadWasRead;
      do await new Promise(requestAnimationFrame);
      while (timesPadWasRead === before);
    });
  }
}
