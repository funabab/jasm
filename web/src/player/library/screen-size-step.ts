import { checkScreenSize } from '../../emulator/discovery/screen-size-check.ts';
import type { ScreenSizeCheck } from '../../emulator/discovery/screen-size-check.ts';
import type { ScreenSizes } from '../../emulator/messages.ts';
import { h } from '../../shared/elements.ts';
import type { IncomingGame } from '../games/incoming-games.ts';
import { openForm } from '../interface/dialog.ts';
import { askForScreenSize, mostLikelySize, sizesOrUsual } from './screen-size-question.ts';

interface CheckedGame {
  game: IncomingGame;
  sizes: ScreenSizes;
}

const CHECKS_AT_ONCE = 2;

async function checkGames(games: IncomingGame[]): Promise<CheckedGame[] | null> {
  const checkedGames: CheckedGame[] = [];
  const runningChecks = new Set<ScreenSizeCheck>();
  const waitingGames = [...games];
  let isCancelled = false;

  const status = h('p', { role: 'status' });
  const showProgress = () => {
    status.textContent = `Finding the screen size of each: ${checkedGames.length} of ${games.length} done.`;
  };
  async function checkWaitingGames() {
    for (let game: IncomingGame | undefined; !isCancelled && (game = waitingGames.shift());) {
      const check = checkScreenSize(game.jar, game.attrs);
      runningChecks.add(check);
      const sizes = await sizesOrUsual(check);
      runningChecks.delete(check);
      check.close();
      if (isCancelled) return;
      checkedGames.push({ game, sizes });
      showProgress();
    }
  }

  showProgress();
  const form = openForm<true | null>({
    title: `Trying ${games.length} games`,
    body: status,
    choices: [['Cancel', null]],
  });
  void form.then(() => {
    isCancelled = true;
    for (const check of runningChecks) check.close();
  });
  await Promise.all(Array.from({ length: CHECKS_AT_ONCE }, checkWaitingGames));
  if (isCancelled) return null;
  form.end(true);
  return checkedGames;
}

export async function chooseScreenSizes(games: IncomingGame[]): Promise<Map<IncomingGame, string> | null> {
  const [firstGame] = games;
  if (!firstGame) return new Map();
  if (games.length === 1) {
    const check = checkScreenSize(firstGame.jar, firstGame.attrs);
    const size = await askForScreenSize({ title: firstGame.title, check });
    return size ? new Map([[firstGame, size]]) : null;
  }
  const checkedGames = await checkGames(games);
  if (!checkedGames) return null;
  const chosenSizes = new Map(checkedGames.map(({ game, sizes }) => [game, mostLikelySize(sizes)]));
  const unsureGames = checkedGames.filter(({ sizes }) => sizes.certainty === 'unsure');
  for (const [i, { game, sizes }] of unsureGames.entries()) {
    const size = await askForScreenSize({
      title: game.title,
      check: checkScreenSize(game.jar, game.attrs, sizes),
      numberText: unsureGames.length > 1 ? `${i + 1} of ${unsureGames.length}. ` : '',
      isOneOfSeveral: true,
    });
    if (!size) break;
    chosenSizes.set(game, size);
  }
  return chosenSizes;
}
