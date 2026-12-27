import type { Bytes } from '../../shared/bytes.ts';
import type { PhoneKey } from './keys.ts';

export type Turn = '' | 'ccw' | 'cw';
export type Pair = [number, number];
type KeyMap = Partial<Record<PhoneKey, PhoneKey>>;

const ARROWS_CLOCKWISE: PhoneKey[] = ['up', 'right', 'down', 'left'];
const SIDE_DIGITS_CLOCKWISE: PhoneKey[] = ['2', '6', '8', '4'];
const CORNER_DIGITS_CLOCKWISE: PhoneKey[] = ['1', '3', '9', '7'];

const turnedClockwise = (quarters: number): KeyMap =>
  Object.fromEntries(
    [ARROWS_CLOCKWISE, SIDE_DIGITS_CLOCKWISE, CORNER_DIGITS_CLOCKWISE].flatMap((circle) =>
      circle.map((key, i) => [key, circle[(i + quarters) % 4]]),
    ),
  );
const SWAPPED_SOFT_KEYS: KeyMap = { softl: 'softr', softr: 'softl' };
const PHONE_KEY_OF_SHOWN_KEY: Record<Exclude<Turn, ''>, KeyMap> = {
  ccw: { ...turnedClockwise(1), ...SWAPPED_SOFT_KEYS },
  cw: { ...turnedClockwise(3), ...SWAPPED_SOFT_KEYS },
};

export const turnedSize = (turn: Turn, width: number, height: number): Pair =>
  turn ? [height, width] : [width, height];

export function turnPixels(turn: Turn, pixels: Bytes, width: number, height: number, reused?: Bytes): Bytes {
  const turned = reused?.length === pixels.length ? reused : new Uint8Array(pixels.length);
  const from = new Uint32Array(pixels.buffer, pixels.byteOffset, width * height);
  const to = new Uint32Array(turned.buffer, turned.byteOffset, width * height);
  for (let y = 0, i = 0; y < height; y++) {
    if (turn === 'ccw')
      for (let at = (width - 1) * height + y, x = 0; x < width; x++, at -= height) to[at] = from[i++] ?? 0;
    else for (let at = height - 1 - y, x = 0; x < width; x++, at += height) to[at] = from[i++] ?? 0;
  }
  return turned;
}

export const toPhonePosition = (turn: Turn, x: number, y: number): Pair => {
  if (turn === 'ccw') return [1 - y, x];
  if (turn === 'cw') return [y, 1 - x];
  return [x, y];
};

export const toPhoneKey = (turn: Turn, shownKey: PhoneKey, digitsAreWriting?: boolean): PhoneKey => {
  const keepsItsMeaning = !turn || (digitsAreWriting && /^\d$/.test(shownKey));
  return keepsItsMeaning ? shownKey : (PHONE_KEY_OF_SHOWN_KEY[turn][shownKey] ?? shownKey);
};
