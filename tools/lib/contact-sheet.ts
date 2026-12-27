import { encodePng, shrinkToRgb } from './png.ts';

const GAP = 4;
const GROUND = 0x3c;

export function drawContactSheet(
  frames: readonly Uint8Array[],
  [width, height]: readonly [number, number],
  { columns, step }: { columns: number; step: number },
): Buffer {
  const cellWidth = Math.floor(width / step);
  const cellHeight = Math.floor(height / step);
  const count = Math.max(frames.length, 1);
  const across = Math.min(columns, count);
  const sheetWidth = across * (cellWidth + GAP);
  const sheetHeight = Math.ceil(count / across) * (cellHeight + GAP);
  const sheet = Buffer.alloc(sheetWidth * sheetHeight * 3, GROUND);
  for (const [index, frame] of frames.entries()) {
    const left = (index % across) * (cellWidth + GAP);
    const top = Math.floor(index / across) * (cellHeight + GAP);
    const picture = shrinkToRgb(frame, width, height, step);
    for (let y = 0; y < cellHeight; y++)
      picture.copy(sheet, ((top + y) * sheetWidth + left) * 3, y * cellWidth * 3, (y + 1) * cellWidth * 3);
  }
  return encodePng(sheetWidth, sheetHeight, sheet);
}
