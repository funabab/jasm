import type { PlayerOptions } from '../index.ts';

const NAMES: Record<keyof PlayerOptions, true> = {
  jar: true,
  title: true,
  gameId: true,
  descriptor: true,
  poster: true,
  autoplay: true,
  controls: true,
  layout: true,
  drop: true,
  storage: true,
  settings: true,
  allow: true,
  language: true,
  styles: true,
};

const isOptionName = (name: string): name is keyof PlayerOptions => Object.hasOwn(NAMES, name);
export const OPTION_NAMES: readonly (keyof PlayerOptions)[] = Object.keys(NAMES).filter(isOptionName);

export function pickOptions(props: PlayerOptions): PlayerOptions {
  const given = Object.entries(props).filter(([name, value]) => isOptionName(name) && value !== undefined);
  return Object.fromEntries(given);
}
