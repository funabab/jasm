import { fetchGame } from '../../../emulator/games/download-cache.ts';
import type { Game } from '../../../emulator/games/game.ts';
import { errorKind, errorMessage } from '../../../shared/errors.ts';
import { describeError } from '../../error-messages.ts';
import { gameInLanguage, languageNames, switchLanguage } from '../../games/game-copies.ts';
import type { GameLanguage } from '../../games/game-copies.ts';
import { ask, tell } from '../../interface/dialog.ts';
import { copyGameSettings } from '../../settings.ts';
import { prepareGame } from '../entering-and-leaving.ts';
import { focusGame } from '../game-elements.ts';
import { startGame } from '../game-session.ts';
import { runningPlayer, state } from '../game-state.ts';
import { markRevealed } from '../loading-cover.ts';
import { readMoments, recordPlay, removeLastPlace, saveLastPlace } from '../saved-moments.ts';
import { drawPanel, togglePanel } from '../settings-panel.ts';
import { RESTART_WARNING } from './apply-settings.ts';

async function confirmChange(language: GameLanguage, copy: Game, isSameFile: boolean): Promise<boolean> {
  const name = language.languages.length > 1 ? 'the other copy' : `in ${languageNames(language)}`;
  const hasLastPlace = !isSameFile && (await readMoments(copy).catch(() => [])).some(([, moment]) => moment.auto);
  return ask({
    title: `Play ${name}?`,
    text: isSameFile
      ? `The game starts again. ${RESTART_WARNING}`
      : `This is another copy of the game, with saves of its own. It ${hasLastPlace ? 'goes on where you left it' : 'starts from its beginning'}, and this one stays as it is for when you come back to it.`,
    yes: `Play ${name}`,
  });
}

async function fetchCopy(copy: Game, button: HTMLButtonElement): Promise<boolean> {
  const { game } = state;
  button.disabled = true;
  try {
    await fetchGame(copy, {
      played: true,
      onProgress: (part) => {
        button.textContent = `Fetching, ${Math.round(part * 100)}%`;
      },
    });
    return true;
  } catch (e) {
    if (state.game !== game) return false;
    drawPanel();
    const { head } = describeError(errorKind(e), { title: copy.title, message: errorMessage(e) });
    await tell({ title: 'The other copy did not come', text: `${head}. The game stays as it is.` });
    return false;
  }
}

export async function changeLanguage(language: GameLanguage, button: HTMLButtonElement): Promise<void> {
  const { game, library } = state;
  if (!game || !library) return;
  const copy = gameInLanguage(language);
  const isSameFile = copy.id === game.id;
  if (!(await confirmChange(language, copy, isSameFile))) return;
  if (!isSameFile && !(await fetchCopy(copy, button))) return;
  if (state.game !== game) return;
  const replacement = switchLanguage(language);
  if (isSameFile) await removeLastPlace(game).catch(() => {});
  else {
    if (runningPlayer()) {
      await recordPlay();
      await saveLastPlace();
    }
    await copyGameSettings(game.id, replacement.id).catch((e: unknown) => console.warn(e));
  }
  state.visit++;
  const { player } = state;
  state.player = null;
  await player?.close();
  if (state.game !== game) return;
  const poster = library.replaceGame(game, replacement);
  togglePanel(false);
  prepareGame(replacement, poster, { isShownAlready: true });
  markRevealed();
  focusGame();
  await startGame(replacement);
}
