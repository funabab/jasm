// Where on the page a finger or a pointer is.
import type { Pair } from '../emulator/player/rotation.ts';

/** Where a touch is in an element, from 0 to 1 both ways, also when the page shows it on its side (`spun`, play/play.ts). */
export function within(e: { clientX: number; clientY: number }, el: Element): Pair {
  const r = el.getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width;
  const y = (e.clientY - r.top) / r.height;
  return document.documentElement.classList.contains('spun') ? [y, 1 - x] : [x, y];
}
