// The name of a game's picture for shared links. It has in it all the picture is made from, so a game that
// changes gets another one, and chats that kept the old one ask again. tools/library/cards.py names them by it.
import { createHash } from 'node:crypto';
import type { Line } from '../emulator/games/game.ts';
const LOOK = 1; // one more when the pictures are drawn in another way
export const card = (g: Line): string =>
  createHash('sha256')
    .update(
      JSON.stringify([
        LOOK,
        g.title,
        g.maker ?? '',
        g.sum,
        g.screen,
        g.adult ? '' : g.still,
        ...(g.turn ? [g.turn] : []),
      ]),
    )
    .digest('hex')
    .slice(0, 16);
