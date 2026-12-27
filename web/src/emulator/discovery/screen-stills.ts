import type { Bytes } from '../../shared/bytes.ts';
import type { SizePreview } from '../messages.ts';
import type { Pair } from '../player/rotation.ts';
import { scorePicture } from './picture-score.ts';
import { runTrial } from './trial-run.ts';
import type { TrialGame } from './trial-run.ts';

interface Frame {
  at: number;
  pixels: Bytes;
  score: number;
}

function filmGame(game: TrialGame, size: Pair, maxRealMs: number): Frame[] {
  const frames: Omit<Frame, 'score'>[] = [];
  const onLook = (machine: { pixels(): Bytes }, at: number) => frames.push({ at, pixels: machine.pixels() });
  runTrial(game, size, { keys: 'a', maxRealMs, onLook }).close();
  return frames.map((frame) => ({ ...frame, score: scorePicture(frame.pixels, size[0]) }));
}

function bestSharedFrame(films: Frame[][], sharedLength: number): number {
  let best = Math.max(0, sharedLength - 1);
  let bestScore = -1;
  for (let i = 0; i < sharedLength; i++) {
    const score = films.reduce((sum, film) => sum + (film[i]?.score ?? 0), 0);
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best;
}

function sharedFrameAt(film: Frame[] | undefined, at: number, sharedLength: number): number {
  const found = film?.findIndex((frame) => frame.at >= at) ?? -1;
  return Math.min(sharedLength - 1, found < 0 ? sharedLength - 1 : found);
}

export function captureStills(
  game: TrialGame,
  sizes: Pair[],
  { maxRealMs = 1500, at }: { maxRealMs?: number; at?: number } = {},
): SizePreview[] {
  const films = sizes.map((size) => filmGame(game, size, maxRealMs));
  const sharedLength = Math.min(...films.map((film) => film.length));
  const chosen = at ? sharedFrameAt(films[0], at, sharedLength) : bestSharedFrame(films, sharedLength);
  return sizes.map((size, i) => {
    const frame = films[i]?.[chosen];
    return { size, at: frame?.at, pixels: frame?.pixels ?? null };
  });
}
