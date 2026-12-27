import type { Screenshot } from '../../emulator/messages.ts';
import type { Player } from '../../emulator/player/player.ts';
import { sleep } from '../../shared/elements.ts';

const SAMPLED_PIXEL_STEP = 13;
const MIN_BRIGHTNESS = 40;
const MIN_COLOURS = 4;
const MAX_COUNTED_COLOURS = 8;

function isBright({ pixels }: Screenshot): boolean {
  let brightnessSum = 0;
  let sampleCount = 0;
  const colours = new Set<number>();
  for (let i = 0; i < pixels.length; i += 4 * SAMPLED_PIXEL_STEP) {
    const [blue = 0, green = 0, red = 0] = pixels.subarray(i, i + 3);
    brightnessSum += red * 0.3 + green * 0.59 + blue * 0.11;
    sampleCount++;
    if (colours.size < MAX_COUNTED_COLOURS) colours.add(blue | (green << 8) | (red << 16));
  }
  return brightnessSum / sampleCount > MIN_BRIGHTNESS && colours.size >= MIN_COLOURS;
}

export async function waitForBrightPicture(player: Player, limitMs = 3000): Promise<boolean> {
  const end = performance.now() + limitMs;
  while (performance.now() < end) {
    const screenshot = await Promise.race([player.request('screenshot'), sleep(400)]);
    if (screenshot && isBright(screenshot)) return true;
    await sleep(80);
  }
  return false;
}
