// The page around the sections: the phone's menu, and each section's own script, loaded near the reader.
import { start as scene } from './scene.ts';
import { start as speed } from './speed.ts';
import { start as nav } from './nav.ts';
import { start as drop } from './drop.ts';
import { wipe, reveal, front, edge, fade } from '../../js/dither.ts';
import { $, $$, one } from '../dom.ts';

document.documentElement.classList.add('js');

// ---------------------------------------------------------------- the phone's menu
const menu = one(HTMLDialogElement, '#menu');
$('.menu-open').addEventListener('click', () => menu.showModal());
menu.addEventListener('click', (e) => {
  if (e.target === menu || (e.target instanceof Element && e.target.closest('a'))) menu.close();
});

// ---------------------------------------------------------------- pictures and dots
fade();
nav($('.bar'));
drop($('.hero'), scene($('.hero .scene')));
speed($('.hero .fast'));
for (const el of $$('[data-wipe]')) wipe(el);
edge();
reveal();
front();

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
  idle(() => void import('./bench.ts').then((m) => m.start()));
  // The game waits until its section is in view: it must not cost the first paint.
  // (Touching the window's edge is not in view.)
  near('#play', () => import('./play.ts'), '-40px 0px');
  near('.ride', () => import('./ride.ts'), '900px 0px');
  near('.board', () => import('./board.ts'), '600px 0px');
  near('.foot', () => import('./snake.ts'), '600px 0px');
}
if (document.readyState === 'complete') later();
else addEventListener('load', later, { once: true });
