import { probeJar } from '../machine/machine.ts';
import type { ScreenSizes } from '../messages.ts';
import type { Pair } from '../player/rotation.ts';
import { DrawKind, drawnOnBoth, nothingDrawn, recordDrawnSizes } from './drawn-sizes.ts';
import type { DrawnSizes } from './drawn-sizes.ts';
import { DEFAULT_SCREEN, PHONE_SCREENS, formatSize, parseSize } from './phone-screen-sizes.ts';
import { MIN_PICTURE_SCORE, scorePicture } from './picture-score.ts';
import { runTrial } from './trial-run.ts';
import type { TrialGame } from './trial-run.ts';

const toPair = (size: string): Pair => parseSize(size) ?? [0, 0];
const area = ([width, height]: Pair) => width * height;

const phoneScreenNames = new Set(PHONE_SCREENS);
const phoneScreens = PHONE_SCREENS.map(toPair);
const screensNoPhoneHad: [Pair, Pair] = [
  [251, 337],
  [197, 229],
];
const mostCommonScreenPerWidth = [
  '240x320',
  '176x208',
  '128x128',
  '101x80',
  '96x65',
  '120x160',
  '132x176',
  '208x208',
  '320x240',
  '240x400',
  '360x640',
].map(toPair);

const MAX_MISSED_PIXELS = 3;
const KIND_WEIGHT: Record<number, number> = {
  [DrawKind.clip]: 3,
  [DrawKind.filledBox]: 3,
  [DrawKind.picture]: 3,
  [DrawKind.buffer]: 3,
  [DrawKind.pixels]: 4,
  [DrawKind.outlinedBox]: 2,
};
const PHONE_SIDE_BONUS = 3;
const NOKIA_TITLE_PICTURE = '176x144';
const NOKIA_SCREEN = '176x208';

function nearestPhoneScreen([width, height]: Pair): Pair | undefined {
  const missedPixels = ([w, h]: Pair) => Math.abs(w - width) + Math.abs(h - height);
  return phoneScreens
    .filter(([w, h]) => Math.abs(w - width) <= MAX_MISSED_PIXELS && Math.abs(h - height) <= MAX_MISSED_PIXELS)
    .sort((a, b) => missedPixels(a) - missedPixels(b))[0];
}

function shareOfBareEdges(
  game: TrialGame,
  [width, height]: Pair,
  [drawnWidth, drawnHeight]: Pair,
  maxRealMs: number,
): number {
  let looks = 0;
  let bareLooks = 0;
  const bytes = new Uint8Array(width * height * 4);
  const pixels = new Uint32Array(bytes.buffer);
  const isOneColour = (left: number, top: number, right: number, bottom: number) => {
    const colour = pixels[top * width + left];
    for (let y = top; y < bottom; y++)
      for (let x = left; x < right; x++) if (pixels[y * width + x] !== colour) return false;
    return true;
  };
  const onLook = (machine: { pixels(out: typeof bytes): unknown }) => {
    machine.pixels(bytes);
    if (scorePicture(bytes, width) < MIN_PICTURE_SCORE) return;
    looks++;
    const isBareBelow = drawnHeight >= height || isOneColour(0, drawnHeight, Math.min(width, drawnWidth), height);
    if (isBareBelow && (drawnWidth >= width || isOneColour(drawnWidth, 0, width, Math.min(height, drawnHeight))))
      bareLooks++;
  };
  runTrial(game, [width, height], { keys: 'a', maxRealMs, onLook }).close();
  return looks ? bareLooks / looks : 0;
}

function largestDrawnExtent(game: TrialGame, [width, height]: Pair, maxRealMs: number): Pair {
  let largestWidth = 0;
  let largestHeight = 0;
  const bytes = new Uint8Array(width * height * 4);
  const pixels = new Uint32Array(bytes.buffer);
  const columnEqualsLast = (x: number) => {
    for (let y = 0; y < height; y++) if (pixels[y * width + x] !== pixels[y * width + width - 1]) return false;
    return true;
  };
  const rowEqualsLast = (y: number) => {
    for (let x = 0; x < width; x++) if (pixels[y * width + x] !== pixels[(height - 1) * width + x]) return false;
    return true;
  };
  const onLook = (machine: { pixels(out: typeof bytes): unknown }) => {
    machine.pixels(bytes);
    if (scorePicture(bytes, width) < MIN_PICTURE_SCORE) return;
    let x = width;
    let y = height;
    while (x > largestWidth && columnEqualsLast(x - 1)) x--;
    while (y > largestHeight && rowEqualsLast(y - 1)) y--;
    largestWidth = Math.max(largestWidth, x);
    largestHeight = Math.max(largestHeight, y);
  };
  runTrial(game, [width, height], { keys: 'a', maxRealMs, onLook }).close();
  return [largestWidth, largestHeight];
}

function screenNamedByFile(jar: TrialGame['jar']): string {
  try {
    return probeJar(jar).screen;
  } catch {
    return '';
  }
}

export function detectScreenSizes(game: TrialGame, { maxRealMs = 1500 }: { maxRealMs?: number } = {}): ScreenSizes {
  const namedByFile = screenNamedByFile(game.jar);
  const onFirst = nothingDrawn();
  const onSecond = nothingDrawn();
  const tryKeys = (keySets: string) => {
    recordDrawnSizes(game, screensNoPhoneHad[0], keySets, maxRealMs, onFirst);
    recordDrawnSizes(game, screensNoPhoneHad[1], keySets, maxRealMs, onSecond);
    return judgeDrawnSizes(game, onFirst, onSecond, namedByFile, maxRealMs);
  };
  const result = tryKeys('ab');
  return result.certainty === 'own' ? result : tryKeys('c');
}

const toUniquePairs = (sizes: (string | undefined)[]): Pair[] =>
  [...new Set(sizes)].flatMap((size) => (size ? [toPair(size)] : []));

function judgeDrawnSizes(
  game: TrialGame,
  onFirst: DrawnSizes,
  onSecond: DrawnSizes,
  namedByFile: string,
  maxRealMs: number,
): ScreenSizes {
  const ownSizes = drawnOnBoth(onFirst.ownSize, onSecond.ownSize);
  const centred = drawnOnBoth(onFirst.centred, onSecond.centred);
  const ownHeights = drawnOnBoth(onFirst.ownHeight, onSecond.ownHeight);
  const ownWidths = drawnOnBoth(onFirst.ownWidth, onSecond.ownWidth);
  const fillsAnyScreen = [...onFirst.fullScreen].some((kind) => onSecond.fullScreen.has(kind));
  const phoneHeights = [...ownHeights.keys()].filter((height) => phoneScreens.some(([, h]) => h === height));
  const phoneWidths = [...ownWidths.keys()].filter((width) => phoneScreens.some(([w]) => w === width));

  const ranked = [...ownSizes]
    .filter(([size, kinds]) => {
      const isUnusedBuffer = fillsAnyScreen && kinds.every((kind) => kind === DrawKind.buffer);
      return phoneScreenNames.has(size) && !isUnusedBuffer;
    })
    .map(([name, kinds]) => {
      const size = toPair(name);
      const hasPhoneSide = phoneWidths.includes(size[0]) || phoneHeights.includes(size[1]);
      const weight = kinds.reduce((sum, kind) => sum + (KIND_WEIGHT[kind] ?? 0), 0);
      return { size, score: weight + (hasPhoneSide ? PHONE_SIDE_BONUS : 0) };
    })
    .sort((a, b) => b.score - a.score);
  if (ranked[0]) {
    const best = chooseLeastBare(game, ranked, ranked[0].score, maxRealMs);
    return { certainty: 'own', sizes: toUniquePairs([best, ...ranked.map(({ size }) => size)].map(formatSize)) };
  }

  if (phoneHeights.length || phoneWidths.length) {
    const drawnSizes = [...ownSizes.keys(), ...centred.keys()].map(toPair);
    const matchesDrawnSide = ([width, height]: Pair) =>
      drawnSizes.some(([w, h]) => (phoneHeights.length ? w === width : h === height));
    const candidates = phoneScreens
      .filter(
        ([width, height]) =>
          (!phoneHeights.length || phoneHeights.includes(height)) &&
          (!phoneWidths.length || phoneWidths.includes(width)),
      )
      .sort((a, b) => +matchesDrawnSide(b) - +matchesDrawnSide(a) || area(b) - area(a));
    if (candidates[0]) {
      const isCertain = candidates.length === 1 || matchesDrawnSide(candidates[0]);
      return { certainty: isCertain ? 'own' : 'unsure', sizes: candidates };
    }
  }

  const nearMiss = [...ownSizes]
    .filter(([, kinds]) => kinds.some((kind) => kind !== DrawKind.buffer))
    .map(([size]) => nearestPhoneScreen(toPair(size)))
    .filter((size) => size !== undefined)
    .sort((a, b) => area(b) - area(a))[0];
  if (nearMiss) return { certainty: fillsAnyScreen ? 'any' : 'own', sizes: [nearMiss] };

  const titleScreen = [...centred.keys()]
    .map((size) => (size === NOKIA_TITLE_PICTURE ? NOKIA_SCREEN : size))
    .filter((size) => phoneScreenNames.has(size))
    .sort((a, b) => toPair(b)[0] - toPair(a)[0])[0];
  if (fillsAnyScreen)
    return { certainty: 'any', sizes: toUniquePairs([titleScreen ?? (namedByFile || formatSize(DEFAULT_SCREEN))]) };
  if (titleScreen) return { certainty: 'own', sizes: toUniquePairs([titleScreen, namedByFile]) };

  return judgeByExtent(game, namedByFile, maxRealMs);
}

function chooseLeastBare(
  game: TrialGame,
  ranked: { size: Pair; score: number }[],
  topScore: number,
  maxRealMs: number,
): Pair {
  const [largest, ...smaller] = ranked
    .filter(({ score }) => score === topScore)
    .map(({ size }) => size)
    .sort((a, b) => area(b) - area(a));
  let best = largest ?? DEFAULT_SCREEN;
  for (const size of smaller) {
    if (shareOfBareEdges(game, best, size, maxRealMs) <= 0.6) break;
    best = size;
  }
  for (const { size } of ranked) {
    const fitsInside = size[0] <= best[0] && size[1] <= best[1] && area(size) < area(best);
    if (fitsInside && shareOfBareEdges(game, best, size, maxRealMs) > 0.8) best = size;
  }
  return best;
}

function judgeByExtent(game: TrialGame, namedByFile: string, maxRealMs: number): ScreenSizes {
  const [trialScreen] = screensNoPhoneHad;
  const extent = largestDrawnExtent(game, trialScreen, maxRealMs);
  const [width, height] = extent;
  const exact = width && height ? nearestPhoneScreen(extent) : undefined;
  if (exact) return { certainty: 'own', sizes: toUniquePairs([formatSize(exact), namedByFile]) };
  const sameWidth =
    width < trialScreen[0]
      ? mostCommonScreenPerWidth.find(([w]) => Math.abs(w - width) <= MAX_MISSED_PIXELS)
      : undefined;
  return {
    certainty: 'unsure',
    sizes: toUniquePairs([sameWidth && formatSize(sameWidth), namedByFile, '240x320', '176x208', '128x128']),
  };
}
