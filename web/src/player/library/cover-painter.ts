import { getContext2d } from '../../shared/canvas.ts';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export class CoverPainter {
  readonly width: number;
  readonly height: number;
  private readonly context: CanvasRenderingContext2D;

  constructor(canvas: HTMLCanvasElement, width: number, height: number) {
    canvas.width = this.width = width;
    canvas.height = this.height = height;
    this.context = getContext2d(canvas);
    this.context.imageSmoothingEnabled = false;
  }

  rect(x: number, y: number, w: number, h: number, colour: string): void {
    if (w <= 0 || h <= 0) return;
    this.context.fillStyle = colour;
    this.context.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }

  dot(x: number, y: number, colour: string): void {
    this.rect(x, y, 1, 1, colour);
  }

  line(fromX: number, fromY: number, toX: number, toY: number, colour: string): void {
    const steps = Math.max(Math.abs(fromX - toX), Math.abs(fromY - toY), 1);
    for (let step = 0; step <= steps; step++) {
      const part = step / steps;
      this.dot(fromX + (toX - fromX) * part, fromY + (toY - fromY) * part, colour);
    }
  }

  disc(centreX: number, centreY: number, radius: number, colour: string): void {
    for (let row = -radius; row <= radius; row++) {
      const half = Math.round(radius * Math.sqrt(1 - (row / (radius + 0.2)) ** 2));
      this.rect(centreX - half, centreY + row, 2 * half + 1, 1, colour);
    }
  }

  star(x: number, y: number, core: string, rays: string): void {
    this.rect(x - 1, y, 3, 1, rays);
    this.rect(x, y - 2, 1, 5, rays);
    this.dot(x, y, core);
  }

  rowOfStars(centreX: number, y: number, count: number, core: string, rays: string): void {
    for (let i = 0; i < count; i++) this.star(Math.round(centreX + (i - (count - 1) / 2) * 12), y, core, rays);
  }

  rowOfDiamonds(left: number, right: number, y: number, colour: string): void {
    for (let x = left; x <= right - 5; x += 8) {
      this.rect(x + 2, y - 2, 1, 5, colour);
      this.rect(x + 1, y - 1, 3, 3, colour);
      this.rect(x, y, 5, 1, colour);
    }
  }

  rowOfChevrons(left: number, right: number, y: number, colour: string): void {
    for (let x = left; x <= right - 6; x += 7)
      for (let i = 0; i < 4; i++) {
        this.dot(x + i, y + i, colour);
        this.dot(x + 6 - i, y + i, colour);
      }
  }

  notchedFrame(x: number, y: number, w: number, h: number, colour: string): void {
    const right = x + w - 1;
    const bottom = y + h - 1;
    this.rect(x + 4, y, w - 8, 1, colour);
    this.rect(x + 4, bottom, w - 8, 1, colour);
    this.rect(x, y + 4, 1, h - 8, colour);
    this.rect(right, y + 4, 1, h - 8, colour);
    for (const [cornerX, cornerY, inX, inY] of [
      [x, y, 1, 1],
      [right, y, -1, 1],
      [x, bottom, 1, -1],
      [right, bottom, -1, -1],
    ] as const)
      for (let i = 1; i <= 4; i++) this.dot(cornerX + inX * (5 - i), cornerY + inY * i, colour);
  }
}
