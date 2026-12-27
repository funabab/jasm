// The engine's parts this page uses, behind one small module, so that only this file changes when
// their names do.
//   showcase(holder, options)  a random popular game, taken straight into play (js/showcase.ts)
//   games()                    the games it picks from
import { Showcase } from '../../js/showcase.ts';
import type { Phase, ShowGame } from '../../js/showcase.ts';
export type { Phase, ShowGame, Showcase };
import type { Play } from '../../js/player.ts';
export { KEYBOARD, PAD } from '../../js/keys.ts';
export { Pads } from '../../js/pads.ts';
export { volume } from '../../js/player.ts';
export { presses } from '../../js/opening.ts';

export const showcase = (holder: Element, options?: Partial<Play>): Showcase => new Showcase(holder, options);
export const games = (): Promise<ShowGame[]> => Showcase.list();
