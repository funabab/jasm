import { $$, findElement } from '../../shared/dom.ts';

export type Direction = 'up' | 'down' | 'left' | 'right';
export type ScreenBox = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom' | 'width' | 'height'>;

const DIRECTIONS: Record<string, Direction> = {
  b12: 'up',
  b13: 'down',
  b14: 'left',
  b15: 'right',
  'l-up': 'up',
  'l-down': 'down',
  'l-left': 'left',
  'l-right': 'right',
};
const OVERLAP_ALLOWED_PX = 4;

const html = document.documentElement;

export const directionOf = (input: string): Direction | undefined => DIRECTIONS[input];

export const isControllerInUse = (): boolean => html.classList.contains('by-pad');
export const markControllerInUse = (): void => html.classList.add('by-pad');
const markControllerUnused = () => html.classList.remove('by-pad');

addEventListener('pointerdown', markControllerUnused, true);
addEventListener('keydown', markControllerUnused, true);
addEventListener(
  'pointermove',
  (e) => {
    if (e.pointerType === 'mouse' && (e.movementX || e.movementY)) markControllerUnused();
  },
  true,
);

export const focus = (el: HTMLElement | null | undefined, options?: FocusOptions): void =>
  el?.focus(isControllerInUse() ? { ...options, focusVisible: true } : options);

export const focusableIn = (scope: ParentNode): HTMLElement[] =>
  $$('button, input, select, summary', scope).filter(
    (el) =>
      !('disabled' in el && el.disabled) &&
      el.checkVisibility({ visibilityProperty: true }) &&
      el.getAttribute('aria-selected') !== 'false',
  );

export function boxOnScreen(el: Element): ScreenBox {
  const box = el.getBoundingClientRect();
  if (!html.classList.contains('spun')) return box;
  return {
    left: box.top,
    right: box.bottom,
    top: innerWidth - box.right,
    bottom: innerWidth - box.left,
    width: box.height,
    height: box.width,
  };
}

const isInSameRow = (a: ScreenBox, b: ScreenBox) =>
  Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > Math.min(a.height, b.height) / 2;

function findNearest(candidates: HTMLElement[], from: HTMLElement, direction: Direction): HTMLElement | undefined {
  const start = boxOnScreen(from);
  const others = candidates.filter((el) => el !== from).map((el) => ({ el, box: boxOnScreen(el) }));
  if (direction === 'left')
    return others
      .filter(({ box }) => isInSameRow(box, start) && box.right <= start.left + OVERLAP_ALLOWED_PX)
      .sort((a, b) => b.box.right - a.box.right)[0]?.el;
  if (direction === 'right')
    return others
      .filter(({ box }) => isInSameRow(box, start) && box.left >= start.right - OVERLAP_ALLOWED_PX)
      .sort((a, b) => a.box.left - b.box.left)[0]?.el;

  const beyond =
    direction === 'up'
      ? others
          .filter(({ box }) => box.bottom <= start.top + OVERLAP_ALLOWED_PX)
          .sort((a, b) => b.box.bottom - a.box.bottom)
      : others.filter(({ box }) => box.top >= start.bottom - OVERLAP_ALLOWED_PX).sort((a, b) => a.box.top - b.box.top);
  const nearest = beyond[0]?.box;
  if (!nearest) return undefined;
  const sideways = ({ left, right }: ScreenBox) => Math.max(0, left - start.right, start.left - right);
  const offCentre = ({ left, right }: ScreenBox) => Math.abs((left + right) / 2 - (start.left + start.right) / 2);
  return beyond
    .filter(({ box }) => isInSameRow(box, nearest))
    .sort((a, b) => sideways(a.box) - sideways(b.box) || offCentre(a.box) - offCentre(b.box))[0]?.el;
}

function moveInOpenList(list: HTMLElement, step: -1 | 0 | 1) {
  const entries = $$(':scope > *', list);
  const index = entries.findIndex((entry) => entry === document.activeElement);
  focus(entries[Math.min(entries.length - 1, Math.max(0, index + step))]);
}

function chooseNeighbour(list: HTMLSelectElement, step: -1 | 1) {
  const index = list.selectedIndex + step;
  if (index < 0 || index >= list.length) return;
  list.selectedIndex = index;
  list.dispatchEvent(new Event('change'));
}

function changeValue(control: HTMLElement, step: -1 | 1): boolean {
  if (control instanceof HTMLInputElement && control.matches('[type=range], [type=number]')) {
    if (step > 0) control.stepUp();
    else control.stepDown();
    for (const type of ['input', 'change']) control.dispatchEvent(new Event(type));
    return true;
  }
  if (control instanceof HTMLSelectElement) {
    chooseNeighbour(control, step);
    return true;
  }
  if (control.matches('[role=tab]') && control.parentElement) {
    const tabs = $$(':scope > *', control.parentElement);
    tabs[(tabs.indexOf(control) + step + tabs.length) % tabs.length]?.click();
    return true;
  }
  return false;
}

export function moveFocus(scope: ParentNode, direction: Direction, focusable?: HTMLElement[]): boolean {
  const step = direction === 'up' || direction === 'left' ? -1 : 1;
  const isSideways = direction === 'left' || direction === 'right';
  const openList = findElement('.chooser-list:not([hidden])', scope);
  if (openList) {
    moveInOpenList(openList, isSideways ? 0 : step);
    return true;
  }
  const candidates = focusable ?? focusableIn(scope);
  const focused = document.activeElement;
  if (!(focused instanceof HTMLElement) || !candidates.includes(focused)) {
    focus(candidates[0]);
    return candidates.length > 0;
  }
  if (isSideways && changeValue(focused, step)) return true;
  const destination = findNearest(candidates, focused, direction);
  focus(destination);
  return !!destination;
}

export function pressFocused(scope: ParentNode): void {
  const focused = document.activeElement;
  if (focused instanceof HTMLElement && focused !== document.body && scope.contains(focused)) focused.click();
  else focus(focusableIn(scope)[0]);
}
