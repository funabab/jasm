import { DEFAULT_SCREEN, formatSize, parseSize } from '../../../web/src/emulator/discovery/phone-screen-sizes.ts';
import { checkScreenSize } from '../../../web/src/emulator/discovery/screen-size-check.ts';
import { emulatorReady } from '../../../web/src/emulator/machine/core-file.ts';
import { probeJar } from '../../../web/src/emulator/machine/machine.ts';
import { programsIn, withProgramFirst } from '../../../web/src/emulator/machine/programs.ts';
import type { Program } from '../../../web/src/emulator/machine/programs.ts';
import type { Moment } from '../../../web/src/emulator/messages.ts';
import { Player } from '../../../web/src/emulator/player/player.ts';
import type { Pair, Turn } from '../../../web/src/emulator/player/rotation.ts';
import type { Bytes } from '../../../web/src/shared/bytes.ts';
import type { JarSource, PlayerOptions, PlayerSettings } from '../types.ts';
import { idOfJar, nameOf, readJar } from './jar-source.ts';
import type { Keeper } from './keeper.ts';

export interface GameSource extends Pick<PlayerOptions, 'title' | 'gameId' | 'descriptor'> {
  jar: JarSource;
}
export interface OpenedGame {
  jar: ArrayBuffer;
  id: string;
  title: string;
  descriptor: string;
  programs: Program[];
}
interface LoadOptions {
  signal: AbortSignal;
  onProgress(share: number): void;
}
interface StartOptions {
  settings: Readonly<PlayerSettings>;
  options: PlayerOptions;
  screen: Pair;
  save?: Bytes;
  moment?: Moment;
}

export const TURNS: Record<PlayerSettings['turn'], Turn> = { none: '', left: 'ccw', right: 'cw' };
const PHONES: Record<PlayerSettings['phone'], number> = {
  auto: 0,
  siemens: 1,
  motorola: 2,
  'old-motorola': 3,
  nokia: 4,
};
const MAY_USE_FILES = 4;
const MAY_USE_CAMERA = 8;

export async function openGame(source: GameSource, { signal, onProgress }: LoadOptions): Promise<OpenedGame> {
  const { descriptor = '' } = source;
  const [jar] = await Promise.all([readJar(source.jar, { signal, onProgress }), emulatorReady()]);
  const ownName = /^MIDlet-Name:[ \t]*(.+?)\s*$/m.exec(`${descriptor}\n${probeJar(jar).manifest}`)?.[1];
  return {
    jar,
    id: source.gameId ?? idOfJar(jar),
    title: source.title ?? ownName ?? nameOf(source.jar),
    descriptor,
    programs: programsIn(jar, descriptor),
  };
}

export async function findScreen(
  { id, jar, descriptor }: OpenedGame,
  chosen: PlayerSettings['screen'],
  keeper: Keeper | null,
): Promise<Pair> {
  const wanted = parseSize(chosen);
  if (wanted) return wanted;
  const kept = await keeper?.loadScreen(id).catch(() => undefined);
  const known = kept && parseSize(kept);
  if (known) return known;
  const check = checkScreenSize(jar, descriptor);
  const { sizes, certainty } = await check.sizes;
  check.close();
  const size = sizes[0] ?? DEFAULT_SCREEN;
  if (certainty !== 'unsure') keeper?.saveScreen(id, formatSize(size)).catch(() => {});
  return size;
}

export const frameMsOf = ({ frameRate }: Readonly<PlayerSettings>): number =>
  frameRate ? Math.floor(1000 / frameRate) : 0;

export const loudnessOf = ({ muted, volume }: Readonly<PlayerSettings>): number => (muted ? 0 : volume);

export function startGame(
  holder: HTMLElement,
  { id, jar, descriptor, programs }: OpenedGame,
  { settings, options, screen, save, moment }: StartOptions,
): Player {
  const [width, height] = screen;
  const program = programs.find(({ number }) => number === settings.program);
  const { allow = [] } = options;
  const player = new Player(holder, {
    jar,
    width,
    height,
    save,
    moment,
    attrs: program ? withProgramFirst(descriptor, program) : descriptor,
    showsPhoneScreens: true,
    abilities: (allow.includes('files') ? MAY_USE_FILES : 0) | (allow.includes('camera') ? MAY_USE_CAMERA : 0),
    filesFolder: `jasm-player-${id.replace(/[^\w-]/g, '_')}`,
    maker: PHONES[settings.phone],
    frameMs: frameMsOf(settings),
    upscaler: settings.upscaler,
    volume: loudnessOf(settings),
    turn: TURNS[settings.turn],
    language: options.language,
    runsInBackground: settings.runHidden,
    mayUseFullCpu: settings.fullProcessor,
  });
  player.configure({ speed: settings.speed });
  return player;
}
