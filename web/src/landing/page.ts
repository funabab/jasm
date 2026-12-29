import { addHoverWipe } from '../shared/dither.ts';
import { $, $$ } from '../shared/dom.ts';
import { loadPatiently, reloadIfOutdated } from '../shared/late-scripts.ts';
import { startFileDrop } from './hero/file-drop.ts';
import { startHeroScene } from './hero/hero-scene.ts';
import { startSpeedTag } from './hero/speed-tag.ts';
import { startNavigation } from './navigation/navigation.ts';
import { startPhoneMenu } from './navigation/phone-menu.ts';
import { blendSectionEdges, revealOnScroll, setBarFront, setScrollFade } from './section-dither.ts';

const IDLE_FALLBACK_MS = 200;
const WELL_INSIDE_WINDOW = '-40px 0px';

const start = (load: () => Promise<() => unknown>): void =>
  void loadPatiently(load).then((startSection) => startSection(), reloadIfOutdated);

function whenNear(selector: string, distance: string, load: () => Promise<(el: HTMLElement) => unknown>): void {
  const el = $(selector);
  const observer = new IntersectionObserver(
    ([entry]) => {
      if (!entry?.isIntersecting) return;
      observer.disconnect();
      start(async () => {
        const startSection = await load();
        return () => startSection(el);
      });
    },
    { rootMargin: distance },
  );
  observer.observe(el);
}

function loadSections(): void {
  const whenIdle = window.requestIdleCallback ?? ((task: () => void) => setTimeout(task, IDLE_FALLBACK_MS));
  whenIdle(() => start(async () => (await import('./speed/benchmark-bars.ts')).startBenchmarkBars));
  whenNear('#play', WELL_INSIDE_WINDOW, async () => (await import('./game/game-demo.ts')).startGameDemo);
  whenNear('.developers', '900px 0px', async () => (await import('../docs/code-boxes.ts')).startCodeBoxes);
  whenNear('.ride', '900px 0px', async () => (await import('./ending/bus-ride.ts')).startBusRide);
  whenNear('.board', '600px 0px', async () => (await import('./features/features-board.ts')).startFeaturesBoard);
  whenNear('.foot', '600px 0px', async () => (await import('./footer/footer-snake.ts')).startFooterSnake);
}

document.documentElement.classList.add('js');
startPhoneMenu();
setScrollFade();
startNavigation($('.bar'));
startFileDrop($('.hero'), startHeroScene($('.hero .scene')));
startSpeedTag($('.hero .fast'));
for (const el of $$('[data-wipe]')) addHoverWipe(el);
blendSectionEdges();
revealOnScroll();
setBarFront();
if (document.readyState === 'complete') loadSections();
else addEventListener('load', loadSections, { once: true });
