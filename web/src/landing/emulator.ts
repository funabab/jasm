// The engine's parts this page uses, behind one small module, so that only this file changes when
// their names do.
//   showcase(holder, options)  a random popular game, taken straight into play (js/showcase.ts)
//   games()                    the games it picks from
import { Showcase } from '../emulator/discovery/showcase.ts';
import type { Phase, ShowGame } from '../emulator/discovery/showcase.ts';
export type { Phase, ShowGame, Showcase };
import type { Play } from '../emulator/player/player.ts';
export { KEYBOARD, PAD } from '../emulator/player/keys.ts';
export { Pads } from '../emulator/player/gamepads.ts';
export { volume } from '../emulator/player/player.ts';
export { presses } from '../emulator/discovery/game-opening.ts';

export const showcase = (holder: Element, options?: Partial<Play>): Showcase => new Showcase(holder, options);
export const games = (): Promise<ShowGame[]> => Showcase.list();
