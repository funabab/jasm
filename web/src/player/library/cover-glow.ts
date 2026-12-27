import { bayerThreshold } from '../../shared/bayer.ts';
import { getContext2d } from '../../shared/canvas.ts';
import { reducedMotion } from '../../shared/media-queries.ts';

export interface GlowSource {
  source: CanvasImageSource;
  rect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>;
  reach: number;
  isMoving: boolean;
}

const CELL_CSS_PX = 6;
const VERTICAL_REACH_CSS_PX = 18;
const TICK_MS = 125;
const SAMPLE_WIDTH = 12;
const SAMPLE_HEIGHT = 16;
const GROUND_LEVEL = 22;

export function createCoverGlow(canvas: HTMLCanvasElement, findSource: () => GlowSource | null): (on: boolean) => void {
  const context = getContext2d(canvas);
  const samples = document.createElement('canvas');
  samples.width = SAMPLE_WIDTH;
  samples.height = SAMPLE_HEIGHT;
  const sampleContext = getContext2d(samples, { willReadFrequently: true });
  sampleContext.imageSmoothingQuality = 'high';
  let isOn = false;
  let strength = 0;
  let latest: GlowSource | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function readSamples(source: CanvasImageSource) {
    try {
      sampleContext.drawImage(source, 0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
    } catch {
      return null;
    }
    return sampleContext.getImageData(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT).data;
  }

  function draw(glow: GlowSource | null) {
    const canvasBox = canvas.getBoundingClientRect();
    const columns = Math.ceil(canvasBox.width / CELL_CSS_PX);
    const rows = Math.ceil(canvasBox.height / CELL_CSS_PX);
    if (!columns || !rows) return;
    if (canvas.width !== columns || canvas.height !== rows) {
      canvas.width = columns;
      canvas.height = rows;
    } else context.clearRect(0, 0, columns, rows);
    if (!strength || !glow) return;
    const colours = readSamples(glow.source);
    if (!colours) return;
    const { reach } = glow;
    const { width, height } = glow.rect;
    const left = glow.rect.left - canvasBox.left;
    const top = glow.rect.top - canvasBox.top;
    const image = context.createImageData(columns, rows);
    for (let row = 0; row < rows; row++) {
      const y = (row + 0.5) * CELL_CSS_PX - top;
      const dy = y < 0 ? -y : y > height ? y - height : 0;
      if (dy > VERTICAL_REACH_CSS_PX) continue;
      const isRowInside = y > CELL_CSS_PX && y < height - CELL_CSS_PX;
      const sampleY = Math.max(0, Math.min(SAMPLE_HEIGHT - 1, (y / height) * SAMPLE_HEIGHT - 0.5));
      const sampleRow = Math.min(SAMPLE_HEIGHT - 2, Math.floor(sampleY));
      const part = sampleY - sampleRow;
      for (let column = 0; column < columns; column++) {
        const x = (column + 0.5) * CELL_CSS_PX - left;
        if (isRowInside && x > CELL_CSS_PX && x < width - CELL_CSS_PX) continue;
        const dx = x < 0 ? -x : x > width ? x - width : 0;
        const nearness = 1 - Math.hypot(dx, dy * (reach / VERTICAL_REACH_CSS_PX)) / reach;
        if (nearness <= 0) continue;
        const sampleColumn = Math.max(0, Math.min(SAMPLE_WIDTH - 1, Math.floor((x / width) * SAMPLE_WIDTH)));
        const above = (sampleRow * SAMPLE_WIDTH + sampleColumn) * 4;
        const below = above + SAMPLE_WIDTH * 4;
        const red = colours[above]! + (colours[below]! - colours[above]!) * part;
        const green = colours[above + 1]! + (colours[below + 1]! - colours[above + 1]!) * part;
        const blue = colours[above + 2]! + (colours[below + 2]! - colours[above + 2]!) * part;
        const luminance = (0.3 * red + 0.59 * green + 0.11 * blue) / 255;
        const density = Math.min(0.75, nearness ** 1.5 * (0.35 + 0.75 * luminance)) * strength;
        if (density <= bayerThreshold(column, row)) continue;
        const at = (row * columns + column) * 4;
        const brightness = 0.25 + 0.4 * nearness;
        image.data[at] = GROUND_LEVEL + red * brightness;
        image.data[at + 1] = GROUND_LEVEL + green * brightness;
        image.data[at + 2] = GROUND_LEVEL + blue * brightness;
        image.data[at + 3] = 255;
      }
    }
    context.putImageData(image, 0, 0);
  }

  function step() {
    timer = undefined;
    if (isOn) {
      latest = findSource();
      isOn = !!latest;
    }
    const goal = isOn ? 1 : 0;
    const largestStep = reducedMotion.matches ? 1 : isOn ? 0.25 : 0.5;
    strength += Math.sign(goal - strength) * Math.min(largestStep, Math.abs(goal - strength));
    draw(latest);
    const isUnfinished = strength !== goal || (isOn && latest?.isMoving);
    if (!document.hidden && isUnfinished) timer = setTimeout(step, TICK_MS);
  }

  document.addEventListener('visibilitychange', () => {
    if (!timer) step();
  });
  return (on) => {
    isOn = on;
    clearTimeout(timer);
    step();
  };
}
