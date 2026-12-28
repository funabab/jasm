import type { PlayerOptions, PlayerSettings } from './types.ts';

export const PLAYER_ATTRIBUTES = [
  'jar',
  'game-title',
  'game-id',
  'descriptor',
  'poster',
  'autoplay',
  'controls',
  'layout',
  'drop',
  'saves',
  'allow',
  'language',
  'upscaler',
  'volume',
  'muted',
  'keypad',
  'turn',
  'screen',
] as const;

const isAllowed = (name: string): name is 'files' | 'camera' => name === 'files' || name === 'camera';

function settingsFrom(element: Element): Partial<PlayerSettings> {
  const volume = element.getAttribute('volume');
  const values: Record<string, unknown> = {
    muted: element.hasAttribute('muted') || undefined,
    volume: volume === null ? undefined : Number(volume),
  };
  for (const name of ['upscaler', 'keypad', 'turn', 'screen']) values[name] = element.getAttribute(name) ?? undefined;
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined));
}

export function optionsFromAttributes(element: Element): PlayerOptions {
  const text = (name: string) => element.getAttribute(name) ?? undefined;
  return {
    jar: text('jar'),
    title: text('game-title'),
    gameId: text('game-id'),
    descriptor: text('descriptor'),
    poster: text('poster'),
    autoplay: element.hasAttribute('autoplay'),
    controls: text('controls') !== 'off',
    layout: text('layout') === 'fill' ? 'fill' : 'flow',
    drop: element.hasAttribute('drop'),
    settings: settingsFrom(element),
    allow: text('allow')?.split(/\s+/).filter(isAllowed),
    language: text('language'),
  };
}
