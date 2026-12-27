// Games drawn sideways, for a phone held on its side. `turn` says how their picture is turned to
// stand upright: 'ccw' against the clock, 'cw' with it, '' for all others. The keys turn with it:
// on a phone held so, its right key points up. All of this is outside the game, which knows nothing of it.
import type { Key } from './keys.ts';
import type { Bytes } from '../machine/machine.ts';

/** How a game is turned; '' for one that stands upright. */
export type Turn = '' | 'ccw' | 'cw';
export type Pair = [number, number];

/** The size of the picture as it is shown. */
export const shape = (turn: Turn, w: number, h: number): Pair => (turn ? [h, w] : [w, h]);

/** The picture turned: one 32-bit number for each dot, w by h, into `out` or a new array. */
export function spin(turn: Turn, px: Bytes, w: number, h: number, out?: Bytes): Bytes {
  const from = new Uint32Array(px.buffer, px.byteOffset, w * h);
  if (out?.length !== px.length) out = new Uint8Array(px.length);
  const to = new Uint32Array(out.buffer, out.byteOffset, w * h);
  // Row by row of what is read, so that both stay near each other in memory.
  for (let y = 0, i = 0; y < h; y++) {
    if (turn === 'ccw') for (let at = (w - 1) * h + y, x = 0; x < w; x++, at -= h) to[at] = from[i++] ?? 0;
    else for (let at = h - 1 - y, x = 0; x < w; x++, at += h) to[at] = from[i++] ?? 0;
  }
  return out;
}
/** A place on the picture as shown, from 0 to 1 both ways, as a place on the phone's screen. */
export const spot = (turn: Turn, x: number, y: number): Pair =>
  turn === 'ccw' ? [1 - y, x] : turn === 'cw' ? [y, 1 - x] : [x, y];

type Turned = Partial<Record<Key, Key>>;
const ROUND: Key[] = ['up', 'right', 'down', 'left'];
const DIGITS: Key[] = ['2', '6', '8', '4'];
const CORNERS: Key[] = ['1', '3', '9', '7'];
const by = (n: number): Turned =>
  Object.fromEntries([ROUND, DIGITS, CORNERS].flatMap((all) => all.map((k, i) => [k, all[(i + n) % 4]])));
// The soft keys lie at the phone's foot, which is on one side now, and the game writes beside them what
// they do. That of the left one is in the lower right corner then (`ccw`), that of the right one in the
// lower left (`cw`), so the key of our row in that corner has to be that one: they change places.
const SOFT: Turned = { softl: 'softr', softr: 'softl' };
const MAP: Record<Exclude<Turn, ''>, Turned> = { ccw: { ...by(1), ...SOFT }, cw: { ...by(3), ...SOFT } };
/** The phone's key for one pressed on a picture that was turned. `text`: the digits write now, and stay what is on them. */
export const keyed = (turn: Turn, name: Key, text?: boolean): Key =>
  !turn || (text && /^\d$/.test(name)) ? name : (MAP[turn][name] ?? name);
