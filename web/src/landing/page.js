// The page around the sections: the phone's menu, and each section's own script, loaded near the reader.
import { start as scene } from './scene.js';
import { start as speed } from './speed.js';
import { start as nav } from './nav.js';
import { start as drop } from './drop.js';
import { wipe, reveal, front, edge, fade } from '../../js/dither.js';

document.documentElement.classList.add('js');

// ---------------------------------------------------------------- the phone's menu
const menu = document.querySelector('#menu');
document.querySelector('.menu-open').addEventListener('click', () => menu.showModal());
menu.addEventListener('click', (e) => {
  if (e.target === menu || e.target.closest('a')) menu.close();
});

// ---------------------------------------------------------------- pictures and dots
fade();
nav(document.querySelector('.bar'));
drop(document.querySelector('.hero'), scene(document.querySelector('.hero .scene')));
speed(document.querySelector('.hero .fast'));
for (const el of document.querySelectorAll('[data-wipe]')) wipe(el);
edge();
reveal();
front();

// ---------------------------------------------------------------- the sections' scripts
function near(selector, load, margin = '0px') {
  const el = document.querySelector(selector);
  const io = new IntersectionObserver(
    ([e]) => {
      if (e.isIntersecting) {
        io.disconnect();
        load().then((m) => m.start(el));
      }
    },
    { rootMargin: margin },
  );
  io.observe(el);
}
function later() {
  const idle = window.requestIdleCallback ?? ((f) => setTimeout(f, 200));
  idle(() => import('./bench.js').then((m) => m.start()));
  // The game waits until its section is in view: it must not cost the first paint.
  // (Touching the window's edge is not in view.)
  near('#play', () => import('./play.js'), '-40px 0px');
  near('.ride', () => import('./ride.js'), '900px 0px');
  near('.board', () => import('./board.js'), '600px 0px');
  near('.foot', () => import('./snake.js'), '600px 0px');
}
if (document.readyState === 'complete') later();
else addEventListener('load', later, { once: true });
