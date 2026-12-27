import { $$ } from '../../shared/dom.ts';
import { h } from '../../shared/elements.ts';

export interface MapMark {
  index: number;
  label?: string;
}
export interface MapSection {
  name: string;
  from: number;
  to: number;
  marks: MapMark[];
  hasLetters: boolean;
}
export interface MapPath extends MapSection {
  element: HTMLElement;
  nameButton: HTMLElement | null;
  dotColumns: number[];
  isHeld: boolean;
}
export interface PathHandlers {
  jumpTo: (index: number) => void;
  currentIndex: () => number;
  pointAt: (path: MapPath, event: PointerEvent, isDragging: boolean) => void;
  stopPointing: () => void;
}

export const MAP_DOT_PX = 2;
const SPACE_BEFORE_FIRST_DOT = 12;

export function markAt(path: MapSection, index: number): number {
  return Math.max(
    0,
    path.marks.findLastIndex((mark) => mark.index <= index),
  );
}

export function columnOf(path: MapPath, index: number): number {
  const current = markAt(path, index);
  const mark = path.marks[current];
  const column = path.dotColumns[current];
  if (!mark || column === undefined) return 0;
  const nextColumn = path.dotColumns[current + 1];
  if (nextColumn === undefined) return column;
  const end = path.marks[current + 1]?.index ?? path.to;
  return column + (nextColumn - column) * Math.min(1, (index - mark.index) / Math.max(1, end - mark.index));
}

export function markNearestTo(path: MapPath, column: number): number {
  let nearest = 0;
  let leastDistance = Infinity;
  path.dotColumns.forEach((dotColumn, i) => {
    const distance = Math.abs(dotColumn - column);
    if (distance < leastDistance) [nearest, leastDistance] = [i, distance];
  });
  return nearest;
}

export function joinSections(sections: MapSection[]): MapSection[] {
  const last = sections.at(-1);
  if (!last || sections.length < 2) return sections;
  const marks = sections.flatMap((section) =>
    section.hasLetters ? section.marks : [{ index: section.from, label: section.name }],
  );
  return [{ name: '', from: 0, to: last.to, marks, hasLetters: true }];
}

function makeSlider(path: MapPath, { jumpTo, currentIndex }: PathHandlers) {
  const { element, marks } = path;
  const last = marks.length - 1;
  element.tabIndex = 0;
  element.setAttribute('role', 'slider');
  element.setAttribute('aria-label', 'Letter');
  element.setAttribute('aria-valuemin', '0');
  element.setAttribute('aria-valuemax', String(last));
  element.onkeydown = (event) => {
    const current = markAt(path, currentIndex());
    const destinations: Record<string, number> = {
      ArrowLeft: current - 1,
      ArrowDown: current - 1,
      ArrowRight: current + 1,
      ArrowUp: current + 1,
      Home: 0,
      End: last,
    };
    const destination = destinations[event.key];
    if (destination === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    const mark = marks[Math.max(0, Math.min(last, destination))];
    if (mark) jumpTo(mark.index);
  };
}

function followPointer(path: MapPath, { pointAt, stopPointing }: PathHandlers) {
  const { element } = path;
  element.onpointerdown = (event) => {
    if (event.button) return;
    event.preventDefault();
    element.setPointerCapture(event.pointerId);
    path.isHeld = true;
    pointAt(path, event, true);
  };
  element.onpointermove = (event) => pointAt(path, event, path.isHeld);
  element.onpointerup = element.onpointercancel = (event) => {
    path.isHeld = false;
    if (event.pointerType !== 'mouse') stopPointing();
  };
  element.onpointerleave = () => {
    if (!path.isHeld) stopPointing();
  };
}

export function createPath(section: MapSection, showsLetters: boolean, handlers: PathHandlers): MapPath {
  const { name, from, marks, hasLetters } = section;
  const element = h(
    hasLetters ? 'div.way.long' : 'div.way',
    null,
    showsLetters && marks.map(({ label }) => h('span', null, label)),
  );
  element.style.setProperty('--n', String(marks.length));
  const nameButton = name
    ? h('button.word', { type: 'button', onclick: () => handlers.jumpTo(from) }, h('span', null, name))
    : null;
  const path: MapPath = { ...section, element, nameButton, dotColumns: [], isHeld: false };
  if (hasLetters) makeSlider(path, handlers);
  else element.setAttribute('aria-hidden', 'true');
  followPointer(path, handlers);
  return path;
}

export function measurePath(path: MapPath, rowLeft: number): void {
  const { left, right } = path.element.getBoundingClientRect();
  const first = (left - rowLeft) / MAP_DOT_PX + SPACE_BEFORE_FIRST_DOT;
  const last = (right - rowLeft) / MAP_DOT_PX - SPACE_BEFORE_FIRST_DOT;
  const steps = path.marks.length - 1;
  path.dotColumns = path.marks.map((_, i) =>
    Math.round(steps > 0 ? first + ((last - first) * i) / steps : (first + last) / 2),
  );
  $$('span', path.element).forEach((letter, i) => {
    letter.style.left = `${(path.dotColumns[i] ?? 0) * MAP_DOT_PX - (left - rowLeft)}px`;
  });
}
