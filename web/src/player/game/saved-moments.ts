import { putUserData } from '../../emulator/games/download-cache.ts';
import { toStoredGame } from '../../emulator/games/game.ts';
import type { Game, PlayedGame } from '../../emulator/games/game.ts';
import { buildId } from '../../emulator/machine/core-file.ts';
import type { Moment, Screenshot } from '../../emulator/messages.ts';
import { screenshotToCanvas } from '../../emulator/player/player.ts';
import * as store from '../../emulator/storage/database.ts';
import type { Bytes } from '../../shared/bytes.ts';
import { isAnything, isBlob, isBoolean, isNumber, isRecord, isString, recordOf } from '../../shared/guards.ts';
import { pictureTurn, state } from './game-state.ts';

export interface StoredMoment extends Partial<Omit<Moment, 'memory'>> {
  when?: number;
  thumb?: Blob | null;
  build?: string;
  auto?: boolean;
  size?: string;
  data?: Blob;
}
interface MomentFilter {
  onlyLastPlace?: boolean;
}

const SCREENSHOT_TIMEOUT_ON_LEAVING_MS = 500;
const MIN_COLOURS_WORTH_KEEPING = 13;
const COLOUR_SAMPLE_STEP = 37;

const isStoredMoment = recordOf<StoredMoment>(
  {},
  {
    when: isNumber,
    thumb: isBlob,
    build: isString,
    auto: isBoolean,
    size: isString,
    data: isBlob,
    width: isNumber,
    height: isNumber,
    h: (v): v is bigint => typeof v === 'bigint',
    px: isNumber,
    sound: isNumber,
    clock: isNumber,
  },
);
const isPlayRecord = recordOf<Pick<PlayedGame, 'secs' | 'thumb'>>({}, { secs: isNumber, thumb: isBlob });

const compress = (bytes: Bytes): Promise<Blob> =>
  new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
const decompress = async (blob: Blob): Promise<Bytes> =>
  new Uint8Array(await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
const toWebp = (screenshot: Screenshot, quality: number): Promise<Blob | null> =>
  new Promise((resolve) => screenshotToCanvas(screenshot).toBlob(resolve, 'image/webp', quality));

export async function readMoments(game: Game): Promise<[key: string, moment: StoredMoment][]> {
  const stored = await store.getByPrefix('states', game.id + '/', isAnything);
  return stored.map(([key, value]) => [key, isStoredMoment(value) ? value : {}]);
}

async function saveMoment({ auto }: { auto: boolean }): Promise<void> {
  const { player, game } = state;
  if (!player || !game) throw new Error('the game is over');
  const timeoutMs = auto ? 4000 : 10000;
  const [screenshot, snapshot, build] = await Promise.all([
    player.request('screenshot', timeoutMs),
    player.request('snapshot', timeoutMs),
    buildId(),
  ]);
  if (!screenshot || !snapshot) throw new Error('the game does not answer');
  const thumb = await toWebp(screenshot, 0.85);
  const { memory, ...machineState } = snapshot;
  const key = `${game.id}/${Date.now()}`;
  await putUserData('states', key, {
    when: Date.now(),
    thumb,
    build,
    auto,
    ...machineState,
    size: `${player.width}x${player.height}`,
    data: await compress(memory),
  } satisfies StoredMoment);
  if (auto) await removeLastPlace(game, { exceptKey: key });
  store.requestPersistence();
}

export const saveMomentForVisitor = (): Promise<void> => saveMoment({ auto: false });
export const saveLastPlace = (): Promise<void> => saveMoment({ auto: true }).catch(() => {});

export async function removeLastPlace(game: Game | null, { exceptKey }: { exceptKey?: string } = {}): Promise<void> {
  if (!game) return;
  for (const [key, moment] of await readMoments(game))
    if (moment.auto && key !== exceptKey) await store.remove('states', key);
}

export async function keepLastPlaceAsMoment(game: Game): Promise<void> {
  for (const [key, moment] of await store.getByPrefix('states', game.id + '/', isRecord))
    if (moment.auto) await store.put('states', key, { ...moment, auto: false });
}

export const removeMoment = (key: string): Promise<void> => store.remove('states', key);

export async function findLatestMoment(
  game: Game | null,
  { onlyLastPlace = false }: MomentFilter = {},
): Promise<StoredMoment | undefined> {
  const moments = game ? await readMoments(game).catch(() => []) : [];
  if (!moments.length) return undefined;
  const build = await buildId();
  return moments.filter(([, moment]) => moment.build === build && (!onlyLastPlace || moment.auto)).pop()?.[1];
}

const isFiniteNumber = (v: number | undefined): v is number => Number.isFinite(v);

export async function unpackMoment(stored: StoredMoment): Promise<Moment | undefined> {
  const { width, height, h, px, sound, clock, data } = stored;
  if (!isFiniteNumber(width) || !isFiniteNumber(height)) return undefined;
  if (!isFiniteNumber(px) || !isFiniteNumber(sound) || !isFiniteNumber(clock)) return undefined;
  if (h === undefined || !data) return undefined;
  try {
    return { width, height, h, px, sound, clock, memory: await decompress(data) };
  } catch {
    return undefined;
  }
}

let playTimeCountedUntil = 0;
export function startPlayTime(): void {
  playTimeCountedUntil = performance.now();
}

function takePlayedSeconds(): number {
  const now = performance.now();
  const seconds = (now - playTimeCountedUntil) / 1000;
  playTimeCountedUntil = now;
  return seconds;
}

function isWorthKeeping({ pixels }: Screenshot): boolean {
  const samples = new Uint32Array(pixels.buffer).filter((_, i) => i % COLOUR_SAMPLE_STEP === 0);
  return new Set(samples).size >= MIN_COLOURS_WORTH_KEEPING;
}

export async function recordPlay(): Promise<Blob | null> {
  const { player, game } = state;
  if (!player || !game) return null;
  const seconds = takePlayedSeconds();
  const key = 'seen/' + game.id;
  const previous = await store.get('games', key, isPlayRecord).catch(() => null);
  const screenshot = await player.request('screenshot', SCREENSHOT_TIMEOUT_ON_LEAVING_MS);
  const thumb = screenshot && isWorthKeeping(screenshot) ? await toWebp(screenshot, 0.9) : (previous?.thumb ?? null);
  await putUserData('games', key, {
    ...toStoredGame({ ...game, turn: pictureTurn() }),
    last: Date.now(),
    secs: (previous?.secs || 0) + seconds,
    thumb,
  }).catch(() => {});
  return thumb;
}
