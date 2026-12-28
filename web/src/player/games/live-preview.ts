import { parseSize } from '../../emulator/discovery/phone-screen-sizes.ts';
import { findPreview, storedPreview } from '../../emulator/discovery/preview-finder.ts';
import { screenSizeFor } from '../../emulator/discovery/stored-screen-size.ts';
import { fetchGame } from '../../emulator/games/download-cache.ts';
import type { Game } from '../../emulator/games/game.ts';
import { readAttributes } from '../../emulator/games/sources.ts';
import { emulatorReady } from '../../emulator/machine/core-file.ts';
import type { Screenshot } from '../../emulator/messages.ts';
import { Player } from '../../emulator/player/player.ts';
import { sleep } from '../../shared/elements.ts';
import { AppError, errorKind, errorMessage } from '../../shared/errors.ts';
import type { ErrorKind } from '../../shared/errors.ts';
import { waitForBrightPicture } from './bright-picture.ts';

export type PreviewState = 'fetching' | 'starting' | 'playing' | 'still' | 'failed';
type PreviewListener = (state: PreviewState, progress?: number, errorKind?: ErrorKind) => void;

export interface LivePreview {
  close(): void;
  readonly player: Player | null;
}

const FIRST_PICTURE_TIMEOUT_MS = 30000;
const TOO_SLOW = 'slow';
const MOTION_CHECKS = 5;
const MOTION_CHECK_INTERVAL_MS = 320;
const MIN_CHECKS_WITH_MOTION = 3;
const MIN_CHANGED_SHARE = 0.04;

const withoutShowcaseNotes = ({ still, opening: _opening, digits: _digits, ...game }: Game): Game => ({
  ...game,
  still: still || undefined,
});

export const findGamePicture = async (game: Game, signal?: AbortSignal): Promise<Blob | null | undefined> =>
  navigator.connection?.saveData
    ? storedGamePicture(game)
    : findPreview(withoutShowcaseNotes(game), { signal }).then((note) => note.png ?? null);

export const storedGamePicture = (game: Game): Promise<Blob | null | undefined> =>
  storedPreview(withoutShowcaseNotes(game)).then(
    (note) => note && (note.png ?? null),
    () => undefined,
  );

function changedShare(before: Screenshot | undefined, after: Screenshot | undefined): number {
  if (!before || !after || before.pixels.length !== after.pixels.length) return 1;
  const a = new Uint32Array(before.pixels.buffer, before.pixels.byteOffset, before.pixels.length >> 2);
  const b = new Uint32Array(after.pixels.buffer, after.pixels.byteOffset, after.pixels.length >> 2);
  let changed = 0;
  for (let i = 0; i < a.length; i += 3) if (a[i] !== b[i]) changed++;
  return changed / (a.length / 3);
}

async function isMoving(player: Player, signal: AbortSignal): Promise<boolean> {
  let checksWithMotion = 0;
  let previous = await player.request('screenshot');
  for (let i = 0; i < MOTION_CHECKS && !signal.aborted; i++) {
    await sleep(MOTION_CHECK_INTERVAL_MS);
    if (signal.aborted) break;
    const current = await player.request('screenshot');
    if (changedShare(previous, current) > MIN_CHANGED_SHARE) checksWithMotion++;
    previous = current;
  }
  return checksWithMotion >= MIN_CHECKS_WITH_MOTION;
}

const firstDetailedPicture = (player: Player, signal: AbortSignal): Promise<unknown> =>
  new Promise((resolve, reject) => {
    player.on('detailedPicture', resolve, { once: true });
    setTimeout(() => reject(new Error(TOO_SLOW)), FIRST_PICTURE_TIMEOUT_MS);
    signal.addEventListener('abort', () => reject(signal.reason));
    player.on('state', (state) => {
      if (state.fault || state.hasEnded) reject(new AppError(state.errorKind ?? 'game-error', state.fault));
    });
  });

export function startLivePreview(game: Game, holder: Element, tell: PreviewListener): LivePreview {
  const abort = new AbortController();
  const { signal } = abort;
  let player: Player | null = null;

  const loadPlayer = async (): Promise<Player | null> => {
    tell('fetching', 0);
    const jar = await fetchGame(game, {
      onProgress: (progress) => {
        if (!signal.aborted) tell('fetching', progress);
      },
    });
    signal.throwIfAborted();
    tell('starting', 0);
    await emulatorReady();
    signal.throwIfAborted();
    const attrs = await readAttributes(game);
    const [width, height] = parseSize(await screenSizeFor(game, jar, attrs)) ?? [240, 320];
    const note = await findPreview(withoutShowcaseNotes(game), { signal, jar });
    signal.throwIfAborted();
    if (note.kind !== 'play' && note.kind !== 'moving') return null;
    return new Player(holder, {
      jar,
      attrs,
      width,
      height,
      silent: true,
      abilities: 0,
      upscaler: 'crisp',
      turn: game.turn,
      opening: { keys: note.keys, until: note.until ?? 0 },
    });
  };

  const followPlayer = (started: Player) => {
    started.on(
      'detailedPicture',
      () => {
        started.hasDetailedPicture = true;
      },
      { once: true },
    );
    started.on('opening', ({ progress }) => {
      if (!signal.aborted) tell('starting', progress);
    });
    started.on('state', (state) => {
      if ((state.fault || state.hasEnded) && !signal.aborted) tell('failed', 0, state.errorKind);
    });
  };

  const run = async () => {
    if (navigator.connection?.saveData) {
      tell('still');
      return;
    }
    const started = await loadPlayer();
    if (!started) {
      tell('still');
      return;
    }
    player = started;
    followPlayer(started);
    await firstDetailedPicture(started, signal);
    await waitForBrightPicture(started);
    if (signal.aborted) return;
    const moves = await isMoving(started, signal);
    if (signal.aborted) return;
    if (moves) tell('playing', 1);
    else {
      tell('still');
      void started.close();
      player = null;
    }
  };

  void run().catch((e: unknown) => {
    if (!signal.aborted) void player?.close();
    player = null;
    tell(errorMessage(e) === TOO_SLOW ? 'still' : 'failed', 0, errorKind(e));
  });

  return {
    close() {
      abort.abort();
      void player?.close();
      player = null;
    },
    get player() {
      return player;
    },
  };
}
