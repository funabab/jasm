import { createPlayer } from '../index.ts';
import type { JasmPlayer, PlayerEvents, PlayerOptions } from '../index.ts';

export interface PlayerListeners {
  onReady?: (player: JasmPlayer) => void;
  onState?: (state: PlayerEvents['state']) => void;
  onError?: (error: PlayerEvents['error']) => void;
  onSettings?: (settings: PlayerEvents['settings']) => void;
  onMoment?: (moment: PlayerEvents['moment']) => void;
  onSave?: () => void;
  onLink?: (address: string) => void;
  onFps?: (fps: number) => void;
}

export function mountPlayer(holder: HTMLElement, options: PlayerOptions, listeners: () => PlayerListeners): JasmPlayer {
  const player = createPlayer(holder, options);
  player.on('state', (state) => listeners().onState?.(state));
  player.on('error', (error) => listeners().onError?.(error));
  player.on('settings', (settings) => listeners().onSettings?.(settings));
  player.on('moment', (moment) => listeners().onMoment?.(moment));
  player.on('save', () => listeners().onSave?.());
  player.on('link', (address) => listeners().onLink?.(address));
  player.on('fps', (fps) => listeners().onFps?.(fps));
  listeners().onReady?.(player);
  return player;
}
