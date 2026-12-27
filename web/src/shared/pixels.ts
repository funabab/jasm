type PixelBytes = Uint8Array | Uint8ClampedArray;

export function copyBgraAsRgba(bgra: PixelBytes, rgba: PixelBytes, keepsAlpha = false): void {
  for (let i = 0; i < bgra.length; i += 4) {
    const blue = bgra[i] ?? 0;
    rgba[i] = bgra[i + 2] ?? 0;
    rgba[i + 1] = bgra[i + 1] ?? 0;
    rgba[i + 2] = blue;
    rgba[i + 3] = keepsAlpha ? (bgra[i + 3] ?? 0) : 255;
  }
}
