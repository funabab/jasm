// The engine's parts this page uses, behind one small module, so that only this file changes when
// their names do.
//   showcase(holder, options)  a random popular game, taken straight into play (js/showcase.ts)
//   games()                    the games it picks from
import { Showcase } from '../emulator/discovery/showcase.ts';
import type { ShowcasePhase, ShowcaseGame } from '../emulator/discovery/showcase.ts';
export type { ShowcasePhase as Phase, ShowcaseGame as ShowGame, Showcase };
import type { PlayerOptions } from '../emulator/player/player.ts';
export { DEFAULT_KEYBOARD as KEYBOARD, DEFAULT_CONTROLLER as PAD } from '../emulator/player/keys.ts';
export { Gamepads as Pads } from '../emulator/player/gamepads.ts';
export { setVolume as volume } from '../emulator/player/speaker.ts';
export { parseKeys as presses } from '../emulator/discovery/game-opening.ts';

export const showcase = (holder: Element, options?: Partial<PlayerOptions>): Showcase => new Showcase(holder, options);
export const games = (): Promise<ShowcaseGame[]> => Showcase.loadGames();
