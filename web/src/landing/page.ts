// The page around the sections: the phone's menu, and each section's own script, loaded near the reader.
import { start as scene } from './hero-scene.ts';
import { start as speed } from './speed-tag.ts';
import { start as nav } from './navigation.ts';
import { start as drop } from './file-drop.ts';
import { blendSectionEdges, revealOnScroll, setBarFront, setScrollFade } from './section-dither.ts';
import { addHoverWipe } from '../shared/dither.ts';
import { $, $$, getElementOf } from '../shared/dom.ts';

document.documentElement.classList.add('js');

// ---------------------------------------------------------------- the phone's menu
const menu = getElementOf(HTMLDialogElement, '#menu');
$('.menu-open').addEventListener('click', () => menu.showModal());
menu.addEventListener('click', (e) => {
  if (e.target === menu || (e.target instanceof Element && e.target.closest('a'))) menu.close();
});

// ---------------------------------------------------------------- pictures and dots
setScrollFade();
nav($('.bar'));
drop($('.hero'), scene($('.hero .scene')));
speed($('.hero .fast'));
for (const el of $$('[data-wipe]')) addHoverWipe(el);
blendSectionEdges();
revealOnScroll();
setBarFront();

// ---------------------------------------------------------------- the sections' scripts
function near(selector: string, load: () => Promise<{ start(el: HTMLElement): void }>, margin = '0px') {
  const el = $(selector);
  const io = new IntersectionObserver(
    ([e]) => {
      if (e?.isIntersecting) {
        io.disconnect();
        void load().then((m) => m.start(el));
      }
    },
    { rootMargin: margin },
  );
  io.observe(el);
}
function later() {
  const idle = window.requestIdleCallback ?? ((f: () => void) => setTimeout(f, 200));
  idle(() => void import('./benchmark-bars.ts').then((m) => m.start()));
  // The game waits until its section is in view: it must not cost the first paint.
  // (Touching the window's edge is not in view.)
  near('#play', () => import('./game-demo.ts'), '-40px 0px');
  near('.ride', () => import('./bus-ride.ts'), '900px 0px');
  near('.board', () => import('./features-board.ts'), '600px 0px');
  near('.foot', () => import('./footer-snake.ts'), '600px 0px');
}
if (document.readyState === 'complete') later();
else addEventListener('load', later, { once: true });
