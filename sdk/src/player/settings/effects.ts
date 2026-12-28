import type { Player } from '../../../../web/src/emulator/player/player.ts';
import type { PlayerSettings } from '../../types.ts';
import { frameMsOf, loudnessOf, TURNS } from '../opened-game.ts';
import type { Setting } from './values.ts';

type Effect = (game: Player, settings: Readonly<PlayerSettings>) => void;

const changeVolume: Effect = (game, settings) => game.setVolume(loudnessOf(settings));

const EFFECTS: Partial<Record<Setting, Effect>> = {
  volume: changeVolume,
  muted: changeVolume,
  upscaler: (game, { upscaler }) => game.setPicture({ upscaler }),
  turn: (game, { turn }) => game.setTurn(TURNS[turn]),
  speed: (game, { speed }) => game.configure({ speed }),
  frameRate: (game, settings) => game.configure({ frameMs: frameMsOf(settings) }),
  runHidden: (game, { runHidden }) => game.configure({ runsInBackground: runHidden }),
  fullProcessor: (game, { fullProcessor }) => game.configure({ mayUseFullCpu: fullProcessor }),
};

export function applyToGame(game: Player, settings: Readonly<PlayerSettings>, changed: readonly Setting[]): void {
  for (const name of changed) EFFECTS[name]?.(game, settings);
}
