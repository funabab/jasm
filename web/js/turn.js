// Games drawn sideways, for a phone held on its side. `turn` says how their picture is turned to
// stand upright: 'ccw' against the clock, 'cw' with it, '' for all others. The keys turn with it:
// on a phone held so, its right key points up. All of this is outside the game, which knows nothing of it.

/** The size of the picture as it is shown. */
export const shape = (turn, w, h) => (turn ? [h, w] : [w, h]);

/** The picture turned: one 32-bit number for each dot, w by h, into `out` or a new array. */
export function spin(turn, px, w, h, out) {
  const from = new Uint32Array(px.buffer, px.byteOffset, w * h);
  if (out?.length !== px.length) out = new Uint8Array(px.length);
  const to = new Uint32Array(out.buffer, out.byteOffset, w * h);
  // Row by row of what is read, so that both stay near each other in memory.
  for (let y = 0, i = 0; y < h; y++) {
    if (turn === 'ccw') for (let at = (w - 1) * h + y, x = 0; x < w; x++, at -= h) to[at] = from[i++];
    else for (let at = h - 1 - y, x = 0; x < w; x++, at += h) to[at] = from[i++];
  }
  return out;
}
/** A place on the picture as shown, from 0 to 1 both ways, as a place on the phone's screen. */
export const spot = (turn, x, y) => (turn === 'ccw' ? [1 - y, x] : turn === 'cw' ? [y, 1 - x] : [x, y]);

const ROUND = ['up', 'right', 'down', 'left'];
const DIGITS = ['2', '6', '8', '4'];
const CORNERS = ['1', '3', '9', '7'];
const by = (n) =>
  Object.fromEntries([ROUND, DIGITS, CORNERS].flatMap((all) => all.map((k, i) => [k, all[(i + n) % 4]])));
// The soft keys lie at the phone's foot, which is on one side now, and the game writes beside them what
// they do. That of the left one is in the lower right corner then (`ccw`), that of the right one in the
// lower left (`cw`), so the key of our row in that corner has to be that one: they change places.
const SOFT = { softl: 'softr', softr: 'softl' };
const MAP = { ccw: { ...by(1), ...SOFT }, cw: { ...by(3), ...SOFT } };
/** The phone's key for one pressed on a picture that was turned. `text`: the digits write now, and stay what is on them. */
export const keyed = (turn, name, text) => (text && /^\d$/.test(name) ? name : (MAP[turn]?.[name] ?? name));
/** Where a touch is in an element, from 0 to 1 both ways, also when the page shows it on its side (`spun`, play/play.js). */
export function within(e, el) {
  const r = el.getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width;
  const y = (e.clientY - r.top) / r.height;
  return document.documentElement.classList.contains('spun') ? [y, 1 - x] : [x, y];
}
