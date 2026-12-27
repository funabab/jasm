const BAYER_2X2 = [0, 2, 3, 1];
const BAYER_4X4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const BAYER_8X8 = Uint8Array.from({ length: 64 }, (_, i) => {
  const x = i % 8;
  const y = Math.floor(i / 8);
  const fine = BAYER_4X4[(y % 4) * 4 + (x % 4)] ?? 0;
  const coarse = BAYER_2X2[(y >> 2) * 2 + (x >> 2)] ?? 0;
  return fine * 4 + coarse;
});

export const bayerThreshold = (x: number, y: number): number => ((BAYER_4X4[(y & 3) * 4 + (x & 3)] ?? 0) + 0.5) / 16;
export const bayerThreshold8x8 = (x: number, y: number): number => ((BAYER_8X8[(y & 7) * 8 + (x & 7)] ?? 0) + 0.5) / 64;
