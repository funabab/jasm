// The engine's parts this page uses, behind one small module, so that only this file changes when
// their names do.
//   showcase(holder, options)  a random popular game, taken straight into play (js/showcase.js)
//   games()                    the games it picks from
import { Showcase } from '../../js/showcase.js';
export { KEYBOARD, PAD } from '../../js/keys.js';
export { Pads } from '../../js/pads.js';
export { volume } from '../../js/player.js';
export { presses } from '../../js/opening.js';

export const showcase = (holder, options) => new Showcase(holder, options);
export const games = () => Showcase.list();
