import { getContext2d } from '../../shared/canvas.ts';
import { $, $$ } from '../../shared/dom.ts';
import { h } from '../../shared/elements.ts';
import { reducedMotion } from '../../shared/media-queries.ts';
import { BODY_HEIGHT, BODY_WIDTH, RunnerTrail, SQUARE_SIZE, drawRunner } from '../../shared/runner.ts';
import { barElement } from './shelf-layout.ts';
import {
  MAP_DOT_PX,
  columnOf,
  createPath,
  joinSections,
  markAt,
  markNearestTo,
  measurePath,
} from './shelf-map-paths.ts';
import type { MapPath, MapSection, PathHandlers } from './shelf-map-paths.ts';

const TICK_MS = 45;
const NARROW_BELOW_PX = 800;
const RUNNER_COLUMNS = (BODY_WIDTH * SQUARE_SIZE) / MAP_DOT_PX;
const RUNNER_ROWS = (BODY_HEIGHT * SQUARE_SIZE) / MAP_DOT_PX;
const HOP_HEIGHT = 10;
const HOP_STARTS_BEFORE_NAME = 7;
const EYES_CLOSED_MS = 130;

const row = $('.bar-in', barElement);
const names = $('nav', row);
const canvas = h('canvas', { 'aria-hidden': 'true' });
const context = getContext2d(canvas);
const tag = h('span.tag', { 'aria-hidden': 'true' });
const trail = new RunnerTrail();
let handlers: PathHandlers;
let leaveFilter: () => void;
let shownSections: MapSection[] | null = null;
let shownFilterName: string | undefined;
let showsOnePath = false;
let paths: MapPath[] = [];
let nameColumns: [left: number, right: number][] = [];
let currentIndex = 0;
let columns = 0;
let rows = 0;
let middleRow = 0;
let runnerColumn: number | null = null;
let lookDirection = 0;
let frame = 0;
let hasClosedEyes = false;
let pointedMark: { path: MapPath; mark: number } | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;

const isNarrow = () => innerWidth < NARROW_BELOW_PX;

export function setUpShelfMap(actions: { jumpTo: (index: number) => void; leaveFilter: () => void }): void {
  leaveFilter = actions.leaveFilter;
  handlers = { jumpTo: actions.jumpTo, currentIndex: () => currentIndex, pointAt, stopPointing };
  row.append(canvas, tag);
  blinkLater();
  const observer = new ResizeObserver(() => {
    if (shownSections && showsOnePath !== isNarrow()) setMapSections(shownSections, shownFilterName);
    else measure();
  });
  observer.observe(row);
  observer.observe(names);
  void document.fonts.ready.then(measure);
}

export function setMapSections(sections: MapSection[], filterName?: string): void {
  shownSections = sections;
  shownFilterName = filterName;
  showsOnePath = isNarrow();
  paths = (showsOnePath ? joinSections(sections) : sections).map((section) =>
    createPath(section, section.hasLetters && !showsOnePath, handlers),
  );
  const elements = paths.flatMap(({ nameButton, element }) =>
    filterName || !nameButton ? [element] : [nameButton, element],
  );
  if (filterName) elements.unshift(createFilterButton(filterName));
  names.replaceChildren(...elements);
  runnerColumn = null;
  measure();
}

export function moveOnMap(index: number): void {
  currentIndex = index;
  const current = currentPath();
  for (const path of paths) {
    path.nameButton?.toggleAttribute('aria-current', path === current);
    if (!path.hasLetters) continue;
    const mark = markAt(path, index);
    path.element.setAttribute('aria-valuenow', String(mark));
    path.element.setAttribute('aria-valuetext', path.marks[path === current ? mark : 0]?.label ?? '');
  }
  wake();
}

function createFilterButton(name: string) {
  return h(
    'button.word.filter',
    { type: 'button', 'aria-label': `Leave ${name}, show all games`, onclick: leaveFilter },
    h('span', null, name),
    h('i', { 'aria-hidden': 'true' }),
  );
}

function currentPath() {
  return paths.find(({ from, to }) => currentIndex >= from && currentIndex < to) ?? paths[0];
}

function measure() {
  const box = row.getBoundingClientRect();
  columns = Math.ceil(box.width / MAP_DOT_PX);
  rows = Math.ceil(box.height / MAP_DOT_PX);
  middleRow = Math.round(rows / 2);
  const width = columns * MAP_DOT_PX;
  const height = rows * MAP_DOT_PX;
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
  }
  for (const path of paths) measurePath(path, box.left);
  nameColumns = $$('.word', names).map((name) => {
    const { left, right } = name.getBoundingClientRect();
    return [(left - box.left) / MAP_DOT_PX, (right - box.left) / MAP_DOT_PX];
  });
  wake();
}

function pointAt(path: MapPath, event: PointerEvent, isDragging: boolean) {
  const column = (event.clientX - row.getBoundingClientRect().left) / MAP_DOT_PX;
  const nearest = markNearestTo(path, column);
  const mark = path.marks[nearest];
  pointedMark = { path, mark: nearest };
  $$('span', path.element).forEach((letter, i) => letter.classList.toggle('on', i === nearest));
  if (isDragging && mark && markAt(path, currentIndex) !== nearest) handlers.jumpTo(mark.index);
  wake();
}

function stopPointing() {
  pointedMark = null;
  for (const letter of $$('.way span.on', names)) letter.classList.remove('on');
  wake();
}

function wake() {
  timer ??= setTimeout(step, 0);
}

function step() {
  timer = undefined;
  const path = currentPath();
  if (!path) return;
  const goal = columnOf(path, currentIndex);
  const start = runnerColumn ?? goal;
  const distance = goal - start;
  const length = Math.abs(distance);
  if (reducedMotion.matches || length < 1) {
    runnerColumn = goal;
    lookDirection = 0;
  } else {
    lookDirection = Math.sign(distance);
    const stride = Math.max(1, Math.min(length * 0.3, Math.max(9, length * 0.16)));
    runnerColumn = start + lookDirection * Math.min(length, stride);
    frame++;
    stepLater();
  }
  const isTrailMoving = trail.advance((runnerColumn - start) * MAP_DOT_PX, reducedMotion.matches);
  if (isTrailMoving && !timer) stepLater();
  draw();
}

function stepLater() {
  timer = setTimeout(step, TICK_MS);
}

function blinkLater() {
  setTimeout(
    () => {
      if (!timer && !document.hidden && !reducedMotion.matches && paths.length) blink();
      blinkLater();
    },
    3800 + Math.random() * 3600,
  );
}

function blink() {
  hasClosedEyes = true;
  draw();
  setTimeout(() => {
    hasClosedEyes = false;
    if (!timer) draw();
  }, EYES_CLOSED_MS);
}

function draw() {
  const column = runnerColumn ?? 0;
  context.setTransform(MAP_DOT_PX, 0, 0, MAP_DOT_PX, 0, 0);
  context.clearRect(0, 0, columns, rows);
  for (const path of paths) drawDots(path, column);
  drawRunnerAt(column);
  showTag(column);
}

function drawDots(path: MapPath, runnerAt: number) {
  const showsItsLetters = path.hasLetters && !showsOnePath && path.element.matches(':hover, :focus-visible');
  if (showsItsLetters) return;
  const [first = 0, second = Infinity] = path.dotColumns;
  const usualSize = second - first < 4 ? 1 : 2;
  path.dotColumns.forEach((column, i) => {
    const isPointedAt = pointedMark?.path === path && pointedMark.mark === i;
    const isEaten = column < runnerAt - 1;
    context.fillStyle = isPointedAt ? '#e6e6e6' : isEaten ? '#404040' : '#7a7a7a';
    const size = isPointedAt ? 4 : usualSize;
    context.fillRect(column - (size >> 1), middleRow - (size >> 1), size, size);
  });
}

function heightOverNames(column: number) {
  const { length, isReversed } = trail;
  const trailColumns = 5 * length;
  const extraLeft = isReversed ? trailColumns : 0;
  const extraRight = isReversed ? 0 : trailColumns;
  let height = 0;
  for (const [left, right] of nameColumns) {
    const fromLeft = column - (left - HOP_STARTS_BEFORE_NAME - extraLeft);
    const fromRight = right + HOP_STARTS_BEFORE_NAME + extraRight - column;
    const part = Math.min(fromLeft, fromRight) / 8;
    if (part > 0) height = Math.max(height, Math.round(HOP_HEIGHT * Math.sin((Math.min(1, part) * Math.PI) / 2)));
  }
  return height;
}

function drawRunnerAt(column: number) {
  const { length, isReversed } = trail;
  const height = heightOverNames(column);
  const bounce = !height && timer && length > 1 && frame % 4 > 1 ? 1 : 0;
  context.setTransform(1, 0, 0, 1, 0, 0);
  drawRunner(
    context,
    Math.round((column - RUNNER_COLUMNS / 2) * MAP_DOT_PX),
    Math.round((middleRow - RUNNER_ROWS / 2 - height - bounce) * MAP_DOT_PX),
    SQUARE_SIZE,
    {
      trailLength: length,
      frame,
      eyeShift: (lookDirection * 2) / 3,
      eyesClosed: hasClosedEyes,
    },
    isReversed,
  );
}

function showTag(runnerAt: number) {
  const current = currentPath();
  if (!current) return;
  const currentMark = markAt(current, currentIndex);
  const { path, mark } = pointedMark ?? { path: current, mark: currentMark };
  const isCurrent = path === current && mark === currentMark;
  const isLetterShownInPath = pointedMark && path.hasLetters && !showsOnePath && !isCurrent;
  const hasText = !isLetterShownInPath && (pointedMark || path.hasLetters);
  tag.textContent = (hasText && path.marks[mark]?.label) || '';
  tag.classList.toggle('lit', !!pointedMark);
  const centre = (pointedMark ? (path.dotColumns[mark] ?? runnerAt) : runnerAt) * MAP_DOT_PX;
  const width = tag.offsetWidth;
  const left = Math.max(0, Math.min(row.clientWidth - width, centre - width / 2));
  tag.style.transform = `translateX(${Math.round(left)}px)`;
}
