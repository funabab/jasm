import { $ } from '../../shared/dom.ts';
import { letCellsArrive } from './arrivals.ts';
import { startControllerDemo } from './controller-demo.ts';
import { createDrawingPlayer } from './drawing-player.ts';
import { startUpscalerComparison } from './upscaler-comparison.ts';

export function startFeaturesBoard(board: HTMLElement): void {
  startUpscalerComparison($('.picture', board));
  startControllerDemo($('.by-pad', board));
  const canvases = [...board.querySelectorAll('[data-art]')].filter((el) => el instanceof HTMLCanvasElement);
  letCellsArrive(canvases.map(createDrawingPlayer));
}
