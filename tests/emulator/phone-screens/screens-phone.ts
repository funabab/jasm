import { must } from '../../../tools/lib/args.ts';
import { KEY_CODES } from '../../../web/src/emulator/player/keys.ts';
import type { PhoneKey } from '../../../web/src/emulator/player/keys.ts';
import { isPhoneScreen, PhoneScreenEvent } from '../../../web/src/emulator/player/phone-screen-state.ts';
import type { PhoneScreen, PhoneScreenItem } from '../../../web/src/emulator/player/phone-screen-state.ts';
import { TestPhone } from '../../lib/test-phone.ts';
import type { TestPhoneOptions } from '../../lib/test-phone.ts';

const HOST_SHOWS_PHONE_SCREENS = 32;
const TYPED_LETTER = 2;
const FINGER_DOWN = 0;
const FINGER_UP = 1;
const FINGER_MOVES = 2;
const COLOUR_OF_FOCUS = 0xf2;
const SHARE_OF_A_LIT_LINE = 0.6;

export const ROWS_OF_MENU = { newGame: 0, form: 1, alert: 2, textBox: 3, canvas: 4, loading: 5 } as const;

export class ScreensPhone extends TestPhone {
  readonly #width: number;
  readonly #height: number;

  constructor(jar: ArrayBuffer, { width = 240, height = 320, ...options }: TestPhoneOptions = {}) {
    super(jar, { width, height, ...options });
    this.#width = width;
    this.#height = height;
    this.run(500);
  }

  static withHost(jar: ArrayBuffer): ScreensPhone {
    return new ScreensPhone(jar, { hostFeatures: HOST_SHOWS_PHONE_SCREENS });
  }

  setHostShowsScreens(showsThem: boolean): void {
    this.machine.hostFeatures = showsThem ? HOST_SHOWS_PHONE_SCREENS : 0;
    this.run(100);
  }

  get shownScreen(): PhoneScreen | null {
    const json = this.machine.screenJson;
    if (!json) return null;
    const screen: unknown = JSON.parse(json);
    if (!isPhoneScreen(screen)) throw new Error(`this is no screen: ${json}`);
    return screen;
  }

  get screen(): PhoneScreen {
    return must(this.shownScreen, "the phone's own screen");
  }

  item(label: string): PhoneScreenItem {
    return must(this.screen.items?.[this.#placeOf(label)], label);
  }

  hasSaid(words: string): boolean {
    return this.log.includes(words);
  }

  pressKeys(...keys: PhoneKey[]): void {
    for (const key of keys) this.press(KEY_CODES[key]);
  }

  type(text: string): void {
    for (const letter of text) {
      this.machine.key(letter.codePointAt(0) ?? 0, TYPED_LETTER);
      this.run(5);
    }
  }

  openFromMenu(row: number): void {
    for (let i = 0; i < row; i++) this.pressKeys('down');
    this.pressKeys('fire');
    this.run(60);
  }

  sendEvent(what: number, item: number, value = 0, text?: string): void {
    this.machine.actOnScreen({ id: this.screen.id, what, item, value, text });
    this.run(60);
  }

  pickRowOfMenu(row: number): void {
    this.sendEvent(PhoneScreenEvent.pick, 0, row);
  }

  chooseCommand(index: number): void {
    this.sendEvent(PhoneScreenEvent.command, -1, index);
  }

  changeItem(label: string, event: keyof typeof PhoneScreenEvent, value = 0, text?: string): void {
    this.sendEvent(PhoneScreenEvent[event], this.#placeOf(label), value, text);
  }

  tap(x: number, y: number): void {
    this.machine.pointer(x, y, FINGER_DOWN);
    this.run(20);
    this.machine.pointer(x, y, FINGER_UP);
    this.run(60);
  }

  drag(x: number, fromY: number, toY: number): void {
    this.machine.pointer(x, fromY, FINGER_DOWN);
    for (let step = 1; step <= 8; step++) {
      this.run(10);
      this.machine.pointer(x, fromY + ((toY - fromY) * step) / 8, FINGER_MOVES);
    }
    this.run(10);
    this.machine.pointer(x, toY, FINGER_UP);
    this.run(60);
  }

  linesOfFocus(): { top: number; bottom: number } {
    const pixels = this.picture();
    const litLines: number[] = [];
    for (let y = 0; y < this.#height; y++) {
      let litPixels = 0;
      for (let x = 0; x < this.#width; x++) {
        const at = (y * this.#width + x) * 4;
        if (pixels[at] === COLOUR_OF_FOCUS && pixels[at + 2] === COLOUR_OF_FOCUS) litPixels++;
      }
      if (litPixels > this.#width * SHARE_OF_A_LIT_LINE) litLines.push(y);
    }
    return { top: litLines[0] ?? -1, bottom: litLines.at(-1) ?? -1 };
  }

  #placeOf(label: string): number {
    const place = this.screen.items?.findIndex((item) => item.label === label) ?? -1;
    if (place < 0) throw new Error(`there is no item "${label}"`);
    return place;
  }
}
