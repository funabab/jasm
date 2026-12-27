import { $, $$ } from '../../shared/dom.ts';
import { reducedMotion } from '../../shared/media-queries.ts';
import { RunnerTrail } from '../../shared/runner.ts';
import { DOT_PX, RUNNER_WIDTH, measureBar } from './bar-layout.ts';
import type { BarElements } from './bar-layout.ts';
import { drawBar } from './bar-painter.ts';
import type { BarRunner } from './bar-painter.ts';
import { LEAP_STEPS, createButtonFlood } from './leap.ts';

const STEP_MS = 45;
const READING_LINE = 0.4;
const TOP_OF_PAGE_PX = 8;
const ROOM_FOR_TRAIL = 6;
const EYES_CLOSED_MS = 130;
const MIN_MS_BETWEEN_BLINKS = 3800;
const MAX_EXTRA_MS_BETWEEN_BLINKS = 3600;

const isAboveReadingLine = (el: HTMLElement) => el.getBoundingClientRect().top < innerHeight * READING_LINE;

function strideTowards(distance: number): number {
  const far = Math.abs(distance);
  const quick = Math.round(far * 0.3);
  const fastest = Math.max(9, Math.round(far * 0.16));
  return Math.sign(distance) * Math.min(far, Math.max(1, Math.min(quick, fastest)));
}

function markCurrentSection(bar: HTMLElement, links: HTMLAnchorElement[], sections: HTMLElement[]): () => void {
  const grounds = $$('main > section, .foot');
  let current: number | undefined;
  let groundUnderBar: HTMLElement | undefined;
  return () => {
    const now = sections.findLastIndex(isAboveReadingLine);
    if (now !== current) {
      current = now;
      for (const [i, link] of links.entries())
        if (i === now) link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
    }
    const ground = grounds.findLast((el) => el.getBoundingClientRect().top <= bar.offsetHeight) ?? grounds[0];
    if (ground && ground !== groundUnderBar) {
      groundUnderBar = ground;
      bar.style.setProperty('--under', getComputedStyle(ground).backgroundColor);
    }
  };
}

function startRunner(elements: BarElements, sections: HTMLElement[]): () => void {
  const { row, links, libraryButton } = elements;
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  canvas.setAttribute('aria-hidden', 'true');
  row.append(canvas);
  const flood = createButtonFlood(libraryButton);
  const runner: BarRunner = {
    x: 0,
    frame: 0,
    look: 0,
    leapStep: 0,
    isMoving: false,
    areEyesClosed: false,
    trail: new RunnerTrail(),
  };
  let layout = measureBar(elements);
  let isPlaced = false;
  let sideOfPointedName = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function fit() {
    layout = measureBar(elements);
    const width = layout.columns * DOT_PX;
    const height = layout.rows * DOT_PX;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }
    flood.fit();
    isPlaced = false;
    wake();
  }

  function placeForScroll(): number {
    const { trails, home } = layout;
    if (scrollY < TOP_OF_PAGE_PX) return home;
    const endOfPage = document.documentElement.scrollHeight - innerHeight;
    const hasTrailPerSection = trails.length > 1;
    const starts = [0];
    if (hasTrailPerSection)
      for (const section of sections)
        starts.push(section.getBoundingClientRect().top + scrollY - innerHeight * READING_LINE);
    let i = starts.length - 1;
    while (i && scrollY < (starts[i] ?? 0)) i--;
    const start = starts[i] ?? 0;
    const end = starts[i + 1] ?? endOfPage;
    const read = Math.min(1, Math.max(0, (scrollY - start) / Math.max(1, end - start)));
    const trail = trails[i];
    if (!trail) return home;
    const [from, to] = trail;
    return Math.round(from + ROOM_FOR_TRAIL + read * Math.max(0, to - from - RUNNER_WIDTH - ROOM_FOR_TRAIL));
  }

  function draw() {
    runner.isMoving = !!timer;
    if (context) drawBar(context, layout, runner);
  }

  function advance() {
    timer = undefined;
    const lastTrail = layout.trails.at(-1);
    if (!lastTrail) return;
    const goal = placeForScroll();
    const distance = goal - runner.x;
    const isGoalAtButton = layout.trails.length > 1 && goal >= lastTrail[1] - RUNNER_WIDTH - 2;
    if (!isPlaced || reducedMotion.matches) {
      isPlaced = true;
      runner.x = goal;
      runner.look = sideOfPointedName;
      runner.leapStep = isGoalAtButton ? LEAP_STEPS : 0;
      runner.trail.advance(0, true);
    } else {
      const xBefore = runner.x;
      const mustLeap = isGoalAtButton && !distance ? runner.leapStep < LEAP_STEPS : runner.leapStep > 0;
      let isBusy = mustLeap;
      if (mustLeap) {
        runner.leapStep = isGoalAtButton ? runner.leapStep + 1 : Math.max(0, runner.leapStep - 2);
        runner.look = 1;
      } else if (distance && !runner.leapStep) {
        runner.x += strideTowards(distance);
        runner.frame++;
        runner.look = Math.sign(distance);
        isBusy = true;
      } else runner.look = sideOfPointedName;
      const isTrailSettling = runner.trail.advance((runner.x - xBefore) * DOT_PX);
      if (isBusy || isTrailSettling) timer = setTimeout(advance, STEP_MS);
    }
    draw();
    flood.show(runner.leapStep);
  }

  function wake() {
    if (!timer) timer = setTimeout(advance, 0);
  }

  function blinkNowAndThen() {
    const blink = () => {
      if (!timer && !document.hidden && !reducedMotion.matches) {
        runner.areEyesClosed = true;
        draw();
        setTimeout(() => {
          runner.areEyesClosed = false;
          if (!timer) draw();
        }, EYES_CLOSED_MS);
      }
      blinkNowAndThen();
    };
    setTimeout(blink, MIN_MS_BETWEEN_BLINKS + Math.random() * MAX_EXTRA_MS_BETWEEN_BLINKS);
  }

  for (const el of [...links, libraryButton]) {
    el.addEventListener('pointerenter', (e) => {
      if (e.pointerType !== 'mouse') return;
      const box = el.getBoundingClientRect();
      const middle = (box.left + box.width / 2 - row.getBoundingClientRect().left) / DOT_PX;
      sideOfPointedName = Math.sign(middle - runner.x - RUNNER_WIDTH / 2);
      wake();
    });
    el.addEventListener('pointerleave', () => {
      sideOfPointedName = 0;
      wake();
    });
  }
  blinkNowAndThen();
  new ResizeObserver(fit).observe(row);
  reducedMotion.addEventListener('change', wake);
  void document.fonts.ready.then(fit);
  fit();
  return wake;
}

export function startNavigation(bar: HTMLElement): void {
  const row = $('.bar-in', bar);
  const links = [...row.querySelectorAll('nav a')].filter((a) => a instanceof HTMLAnchorElement);
  const sections = links.map((link) => $(link.hash));
  const wakeRunner = startRunner(
    {
      row,
      mark: $('.mark', row),
      brandName: $('.brand b', row),
      links,
      libraryButton: $('.bar-open', row),
      menuButton: $('.menu-open', row),
    },
    sections,
  );
  const updateCurrentSection = markCurrentSection(bar, links, sections);
  const followScroll = () => {
    updateCurrentSection();
    wakeRunner();
  };
  addEventListener('scroll', followScroll, { passive: true });
  followScroll();
}
