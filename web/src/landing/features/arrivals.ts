import { dissolve } from '../../shared/dither.ts';
import { $$ } from '../../shared/dom.ts';
import { reducedMotion } from '../../shared/media-queries.ts';
import type { DrawingPlayer } from './drawing-player.ts';

interface Cell {
  startsAt?: number;
}
interface Arrival {
  cell: Cell;
  placeInCell: number;
  appear: () => void;
}

const MS_BETWEEN_CELLS = 110;
const MS_BETWEEN_PARTS = 90;
const APPEAR_MS = 280;
const DRAWING_STARTS_AFTER_MS = 350;
const MS_BETWEEN_DRAWINGS = 450;
const CELLS_IN_A_ROW = 3;

export function letCellsArrive(players: DrawingPlayer[]): void {
  if (reducedMotion.matches) return;
  const arrivals = new Map<Element, Arrival>();
  let lastCellStartsAt = -Infinity;
  const observer = new IntersectionObserver(
    (entries) => {
      const now = performance.now();
      for (const { isIntersecting, target } of entries) {
        const arrival = isIntersecting && arrivals.get(target);
        if (!arrival) continue;
        const { cell, placeInCell, appear } = arrival;
        observer.unobserve(target);
        cell.startsAt ??= lastCellStartsAt = Math.max(now, lastCellStartsAt + MS_BETWEEN_CELLS);
        setTimeout(appear, Math.max(0, cell.startsAt + placeInCell * MS_BETWEEN_PARTS - now));
      }
    },
    { threshold: 0.5 },
  );

  for (const [i, { canvas, play }] of players.entries()) {
    const cell: Cell = {};
    const waitForReader = (el: Element, placeInCell: number, appear: () => void) => {
      arrivals.set(el, { cell, placeInCell, appear });
      observer.observe(el);
    };
    const isBelowWindow = canvas.getBoundingClientRect().top > innerHeight;
    const playSoon = () => {
      setTimeout(play, DRAWING_STARTS_AFTER_MS + (i % CELLS_IN_A_ROW) * MS_BETWEEN_DRAWINGS);
    };
    if (!isBelowWindow) {
      waitForReader(canvas, 0, playSoon);
      continue;
    }
    canvas.style.opacity = '0';
    waitForReader(canvas, 0, () => {
      dissolve(canvas, true, APPEAR_MS);
      playSoon();
    });
    for (const [n, el] of $$('h3, p', canvas.closest('article') ?? canvas).entries()) {
      el.style.opacity = '0';
      waitForReader(el, n + 1, () => {
        dissolve(el, true, APPEAR_MS);
      });
    }
  }
}
