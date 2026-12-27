/** What draws on a canvas. A browser gives none only when it has no memory left for it. */
export function brush(canvas: HTMLCanvasElement, o?: CanvasRenderingContext2DSettings): CanvasRenderingContext2D {
  const g = canvas.getContext('2d', o);
  if (!g) throw new Error('This browser gives nothing to draw with.');
  return g;
}
