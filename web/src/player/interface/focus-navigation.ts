// Going through what is on the screen with a controller, or with the arrow keys: up and down to the
// next row, left and right inside it. Left and right also change tabs, sliders, numbers and lists.
import { $$, findElement } from '../../shared/dom.ts';

const html = document.documentElement;
export type Way = 'up' | 'down' | 'left' | 'right';
const WAYS: Record<string, Way> = {
  b12: 'up',
  b13: 'down',
  b14: 'left',
  b15: 'right',
  'l-up': 'up',
  'l-down': 'down',
  'l-left': 'left',
  'l-right': 'right',
};
/** The direction behind a controller's input, from the cross or the left stick. */
export const way = (input: string): Way | undefined => WAYS[input];
/** Whether the controller was used last. Then what has the focus is always marked: browsers mark it only after a key. */
export const steered = (): boolean => html.classList.contains('by-pad');
export const steering = (): void => html.classList.add('by-pad');
for (const t of ['pointerdown', 'keydown']) addEventListener(t, () => html.classList.remove('by-pad'), true);
addEventListener(
  'pointermove',
  (e) => {
    if (e.pointerType === 'mouse' && (e.movementX || e.movementY)) html.classList.remove('by-pad');
  },
  true,
);
export const focus = (el: HTMLElement | null | undefined, o?: FocusOptions): void =>
  el?.focus(steered() ? { ...o, focusVisible: true } : o);

/** What can be reached in `scope`; of tabs only the open one. */
export const reach = (scope: ParentNode): HTMLElement[] =>
  $$('button, input, select, summary', scope).filter(
    (x) =>
      !('disabled' in x && x.disabled) &&
      x.checkVisibility({ visibilityProperty: true }) &&
      x.getAttribute('aria-selected') !== 'false',
  );
/** A controller moves a list by one: it cannot open it. */
export function turnList(list: HTMLSelectElement, by: number): void {
  const i = list.selectedIndex + by;
  if (i < 0 || i >= list.length) return;
  list.selectedIndex = i;
  list.dispatchEvent(new Event('change'));
}

export type Box = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom' | 'width' | 'height'>;
/** Where something is to the eye, also while the page shows the game on its side (play.ts). */
export function box(el: Element): Box {
  const r = el.getBoundingClientRect();
  if (!html.classList.contains('spun')) return r;
  const right = innerWidth - r.left;
  const top = innerWidth - r.right;
  return { left: r.top, right: r.bottom, top, bottom: right, width: r.height, height: r.width };
}
/** The nearest of `all` from `at` in that direction, or none. */
function next(all: HTMLElement[], at: HTMLElement, dir: Way): HTMLElement | undefined {
  const back = dir === 'up' || dir === 'left';
  const r = box(at);
  const far = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, b0 - a1, a0 - b1);
  const there = all.filter((x) => x !== at).map((x): [HTMLElement, Box] => [x, box(x)]);
  if (dir === 'left' || dir === 'right') {
    const row = there.filter(
      ([, q]) =>
        Math.min(q.bottom, r.bottom) - Math.max(q.top, r.top) > Math.min(q.height, r.height) / 2 &&
        (back ? q.right <= r.left + 4 : q.left >= r.right - 4),
    );
    return row.sort(([, a], [, b]) => (back ? b.right - a.right : a.left - b.left))[0]?.[0];
  }
  const beyond = there
    .filter(([, q]) => (back ? q.bottom <= r.top + 4 : q.top >= r.bottom - 4))
    .sort(([, a], [, b]) => (back ? b.bottom - a.bottom : a.top - b.top));
  const first = beyond[0]?.[1];
  if (!first) return undefined;
  const mid = (r.left + r.right) / 2;
  return beyond
    .filter(
      ([, q]) => Math.min(q.bottom, first.bottom) - Math.max(q.top, first.top) > Math.min(q.height, first.height) / 2,
    )
    .sort(
      ([, a], [, b]) =>
        far(r.left, r.right, a.left, a.right) - far(r.left, r.right, b.left, b.right) ||
        Math.abs((a.left + a.right) / 2 - mid) - Math.abs((b.left + b.right) / 2 - mid),
    )[0]?.[0];
}

/** One step in `scope`; false when there is nothing further that way. `all` leaves some of it out. */
export function steer(scope: ParentNode, dir: Way, all?: HTMLElement[]): boolean {
  const at = document.activeElement;
  const by = dir === 'up' || dir === 'left' ? -1 : 1;
  const across = dir === 'left' || dir === 'right';
  const list = findElement('.chooser-list:not([hidden])', scope);
  if (list) {
    const o = $$(':scope > *', list);
    const i = o.findIndex((x) => x === at);
    focus(o[Math.min(o.length - 1, Math.max(0, i + (across ? 0 : by)))]);
    return true;
  }
  all ??= reach(scope);
  if (!(at instanceof HTMLElement) || !all.includes(at)) {
    focus(all[0]);
    return !!all.length;
  }
  if (across && at instanceof HTMLInputElement && at.matches('[type=range], [type=number]')) {
    at[by > 0 ? 'stepUp' : 'stepDown']();
    for (const t of ['input', 'change']) at.dispatchEvent(new Event(t));
    return true;
  }
  if (across && at instanceof HTMLSelectElement) {
    turnList(at, by);
    return true;
  }
  if (across && at.matches('[role=tab]') && at.parentElement) {
    const o = $$(':scope > *', at.parentElement);
    o[(o.indexOf(at) + by + o.length) % o.length]?.click();
    return true;
  }
  const to = next(all, at, dir);
  focus(to);
  return !!to;
}
/** Presses what has the focus, or gives it to the first thing there is. */
export function push(scope: ParentNode): void {
  const at = document.activeElement;
  if (at instanceof HTMLElement && at !== document.body && scope.contains(at)) at.click();
  else focus(reach(scope)[0]);
}
