import { createHash } from 'node:crypto';
import type { CatalogEntry } from '../emulator/games/game.ts';

const DESIGN_VERSION = 1;

export function sharePictureName(game: CatalogEntry): string {
  const everythingShown = [
    DESIGN_VERSION,
    game.title,
    game.maker ?? '',
    game.sum,
    game.screen,
    game.adult ? '' : game.still,
    ...(game.turn ? [game.turn] : []),
  ];
  return createHash('sha256').update(JSON.stringify(everythingShown)).digest('hex').slice(0, 16);
}
