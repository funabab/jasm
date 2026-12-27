import type { Pair } from '../player/rotation.ts';
import { runTrial } from './trial-run.ts';
import type { TrialGame } from './trial-run.ts';

export const DrawKind = { clip: 1, filledBox: 2, picture: 3, buffer: 4, pixels: 5, outlinedBox: 6 } as const;
const NUMBERS_PER_RECORD = 6;

type KindsBySize<Size> = Map<Size, Set<number>>;

export interface DrawnSizes {
  ownSize: KindsBySize<string>;
  centred: KindsBySize<string>;
  ownWidth: KindsBySize<number>;
  ownHeight: KindsBySize<number>;
  fullScreen: Set<number>;
}

export const nothingDrawn = (): DrawnSizes => ({
  ownSize: new Map(),
  centred: new Map(),
  ownWidth: new Map(),
  ownHeight: new Map(),
  fullScreen: new Set(),
});

function addKind<Size>(kinds: KindsBySize<Size>, size: Size, kind: number): void {
  const known = kinds.get(size);
  if (known) known.add(kind);
  else kinds.set(size, new Set([kind]));
}

export function recordDrawnSizes(
  game: TrialGame,
  screen: Pair,
  keySets: string,
  maxRealMs: number,
  drawn: DrawnSizes,
): void {
  const [screenWidth, screenHeight] = screen;
  for (const keys of keySets) {
    const machine = runTrial(game, screen, { keys, maxRealMs, recordsDrawnSizes: true });
    const records = machine.sizesSeen;
    for (let i = 0; i < records.length; i += NUMBERS_PER_RECORD) {
      const [kind = 0, width = 0, height = 0, isCentred = 0, isOnWholeScreen = 0] = records.subarray(i, i + 5);
      const isPicture = kind === DrawKind.picture || kind === DrawKind.pixels;
      if (isCentred) {
        if (isOnWholeScreen && isPicture) addKind(drawn.centred, `${width}x${height}`, kind);
      } else if (width === screenWidth && height === screenHeight) drawn.fullScreen.add(kind);
      else if (width === screenWidth) {
        if (isOnWholeScreen) addKind(drawn.ownHeight, height, kind);
      } else if (height === screenHeight) {
        if (isOnWholeScreen) addKind(drawn.ownWidth, width, kind);
      } else addKind(drawn.ownSize, `${width}x${height}`, kind);
    }
    machine.close();
  }
}

export const drawnOnBoth = <Size>(a: KindsBySize<Size>, b: KindsBySize<Size>): Map<Size, number[]> =>
  new Map(
    [...a]
      .map(([size, kinds]): [Size, number[]] => [size, [...kinds].filter((kind) => b.get(size)?.has(kind))])
      .filter(([, kinds]) => kinds.length > 0),
  );
