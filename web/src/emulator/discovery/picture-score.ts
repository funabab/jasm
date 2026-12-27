export const MIN_PICTURE_SCORE = 0.02;

const PHONE_UI_BACKGROUND = 0xff0c0c0c;
const COLOUR_SAMPLE_STEP = 3;
const RICH_COLOUR_COUNT = 48;

export function scorePicture(bgra: Uint8Array, width: number): number {
  const pixels = new Uint32Array(bgra.buffer, bgra.byteOffset, bgra.length >> 2);
  const colourCounts = new Map<number, number>();
  let edges = 0;
  pixels.forEach((colour, i) => {
    if (i % COLOUR_SAMPLE_STEP === 0) colourCounts.set(colour, (colourCounts.get(colour) ?? 0) + 1);
    if (i >= width && colour !== pixels[i - 1] && colour !== pixels[i - width]) edges++;
  });
  let largestCount = 0;
  for (const count of colourCounts.values()) if (count > largestCount) largestCount = count;
  const shareOf = (sampleCount: number) => (sampleCount * COLOUR_SAMPLE_STEP) / pixels.length;
  const singleColourShare = shareOf(largestCount);
  const phoneUiShare = shareOf(colourCounts.get(PHONE_UI_BACKGROUND) ?? 0);
  return (
    Math.min(1, (edges / pixels.length) * 2.5) *
    Math.min(1, colourCounts.size / RICH_COLOUR_COUNT) *
    Math.max(0.02, 1 - Math.max(0, singleColourShare - 0.3) * 1.6) *
    Math.max(0.2, 1 - phoneUiShare * 5)
  );
}
