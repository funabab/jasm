import type { Game } from '../../emulator/games/game.ts';
import { readItem, sessionStore, writeItem } from '../../emulator/storage/web-storage.ts';
import { isStringList } from '../../shared/guards.ts';
import { ask } from '../interface/dialog.ts';

const CONFIRMED_GAMES = 'jasm.grown';

const confirmed = new Set<string>(readItem(sessionStore, CONFIRMED_GAMES, isStringList));
const nameInEveryLanguage = (game: Game) => game.slug ?? game.id;

export const needsAdultWarning = (game: Game): boolean => !!game.adult && !confirmed.has(nameInEveryLanguage(game));

export async function confirmAdultGame(game: Game): Promise<boolean> {
  if (!needsAdultWarning(game)) return true;
  const isConfirmed = await ask({
    title: `“${game.title}” is for adults`,
    text: ['It may show nudity or sexual content.', 'Go on only if you are 18 or older.'],
    yes: 'I am 18 or older',
    no: 'Back',
  });
  if (isConfirmed) {
    confirmed.add(nameInEveryLanguage(game));
    writeItem(sessionStore, CONFIRMED_GAMES, [...confirmed]);
  }
  return isConfirmed;
}
