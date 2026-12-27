import { bayerThreshold } from '../../shared/bayer.ts';
import { getContext2d } from '../../shared/canvas.ts';
import { reducedMotion } from '../../shared/media-queries.ts';

export type Glow = 'dark' | 'grey' | 'coloured';

const DOT_PX = 6;
const REACH_SIDEWAYS_PX = 168;
const REACH_UPWARDS_PX = 18;
const STEP_MS = 125;
const FADE_PER_STEP = 0.25;
const SAMPLE_COLUMNS = 12;
const SAMPLE_ROWS = 16;
const GREYS = [38, 44, 51, 59, 68];

export function createGameGlow(canvas: HTMLCanvasElement, screen: HTMLElement): (glow: Glow) => void {
  const context = getContext2d(canvas);
  const sampleCanvas = Object.assign(document.createElement('canvas'), { width: SAMPLE_COLUMNS, height: SAMPLE_ROWS });
  const samples = getContext2d(sampleCanvas, { willReadFrequently: true });
  samples.imageSmoothingQuality = 'high';
  let glow: Glow = 'dark';
  let strength = 0;
  let isVisible = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function sampleGame(): Uint8ClampedArray | null {
    const game = screen.querySelector('.holder canvas');
    if (!(game instanceof HTMLCanvasElement)) return null;
    try {
      samples.drawImage(game, 0, 0, SAMPLE_COLUMNS, SAMPLE_ROWS);
    } catch {
      return null;
    }
    return samples.getImageData(0, 0, SAMPLE_COLUMNS, SAMPLE_ROWS).data;
  }

  function draw() {
    const box = canvas.getBoundingClientRect();
    const screenBox = screen.getBoundingClientRect();
    const columns = Math.ceil(box.width / DOT_PX);
    const rows = Math.ceil(box.height / DOT_PX);
    if (!columns || !rows) return;
    if (canvas.width !== columns || canvas.height !== rows) {
      canvas.width = columns;
      canvas.height = rows;
    }
    context.clearRect(0, 0, columns, rows);
    if (!strength) return;
    const sampled = sampleGame();
    if (!sampled) return;
    const image = context.createImageData(columns, rows);
    const screenLeft = screenBox.left - box.left;
    const screenTop = screenBox.top - box.top;
    const { width, height } = screenBox;
    const isColoured = glow === 'coloured';
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < columns; x++) {
        const onScreenX = (x + 0.5) * DOT_PX - screenLeft;
        const onScreenY = (y + 0.5) * DOT_PX - screenTop;
        const beside = onScreenX < 0 ? -onScreenX : onScreenX > width ? onScreenX - width : 0;
        const above = onScreenY < 0 ? -onScreenY : onScreenY > height ? onScreenY - height : 0;
        if (!beside && !above) continue;
        const distance = Math.hypot(beside, above * (REACH_SIDEWAYS_PX / REACH_UPWARDS_PX));
        const nearness = 1 - distance / REACH_SIDEWAYS_PX;
        if (nearness <= 0) continue;
        const column = Math.max(0, Math.min(SAMPLE_COLUMNS - 1, Math.floor((onScreenX / width) * SAMPLE_COLUMNS)));
        const exactRow = Math.max(0, Math.min(SAMPLE_ROWS - 1, (onScreenY / height) * SAMPLE_ROWS - 0.5));
        const row = Math.min(SAMPLE_ROWS - 2, Math.floor(exactRow));
        const upper = (row * SAMPLE_COLUMNS + column) * 4;
        const lower = upper + SAMPLE_COLUMNS * 4;
        const lowerShare = exactRow - row;
        const colourOf = (channel: number) =>
          sampled[upper + channel]! + (sampled[lower + channel]! - sampled[upper + channel]!) * lowerShare;
        const brightness = (0.3 * colourOf(0) + 0.59 * colourOf(1) + 0.11 * colourOf(2)) / 255;
        if (nearness ** 1.5 * (0.35 + 0.75 * brightness) * strength <= bayerThreshold(x, y)) continue;
        const grey = GREYS[Math.min(4, Math.floor(brightness * nearness * 6))]!;
        const at = (y * columns + x) * 4;
        for (let channel = 0; channel < 3; channel++)
          image.data[at + channel] = isColoured ? 22 + colourOf(channel) * (0.25 + 0.4 * nearness) : grey;
        image.data[at + 3] = 255;
      }
    context.putImageData(image, 0, 0);
  }

  function advance() {
    timer = undefined;
    const isLit = glow !== 'dark';
    const missing = (isLit ? 1 : 0) - strength;
    const most = reducedMotion.matches ? 1 : FADE_PER_STEP;
    strength += Math.sign(missing) * Math.min(most, Math.abs(missing));
    draw();
    if (isVisible && !document.hidden && (isLit || strength)) timer = setTimeout(advance, STEP_MS);
  }

  const wake = () => {
    if (!timer) advance();
  };
  new IntersectionObserver(([entry]) => {
    isVisible = entry?.isIntersecting ?? false;
    if (isVisible) wake();
  }).observe(canvas);
  document.addEventListener('visibilitychange', wake);
  return (nextGlow) => {
    if (nextGlow === glow) return;
    glow = nextGlow;
    wake();
  };
}
