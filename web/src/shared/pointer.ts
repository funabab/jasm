import type { Pair } from '../emulator/player/rotation.ts';

export function positionWithin(e: { clientX: number; clientY: number }, el: Element): Pair {
  const box = el.getBoundingClientRect();
  const x = (e.clientX - box.left) / box.width;
  const y = (e.clientY - box.top) / box.height;
  const isPageOnItsSide = document.documentElement.classList.contains('spun');
  return isPageOnItsSide ? [y, 1 - x] : [x, y];
}
