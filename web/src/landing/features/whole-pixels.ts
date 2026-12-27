export function keepSquaresWhole(canvas: HTMLElement, columns: number, maxSquarePx: number): void {
  const place = canvas.parentElement;
  if (!place) return;
  const fit = () => {
    if (!canvas.isConnected) {
      observer.disconnect();
      return;
    }
    const pixelRatio = devicePixelRatio || 1;
    const room = Math.min(maxSquarePx * columns, canvas.parentElement?.clientWidth ?? 0);
    if (!room) return;
    const squareInDevicePixels = Math.max(1, Math.floor((room * pixelRatio) / columns + 0.01));
    canvas.style.width = `${(squareInDevicePixels * columns) / pixelRatio}px`;
  };
  const observer = new ResizeObserver(fit);
  observer.observe(place);
  fit();
}
