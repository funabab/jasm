import { buildId } from '../../emulator/machine/core-file.ts';
import { errorName } from '../../shared/errors.ts';
import { tell } from '../interface/dialog.ts';
import { announce } from './game-elements.ts';
import { reportFailure, runGame } from './game-session.ts';
import { currentVisit, pauseForDialog, runningPlayer, state } from './game-state.ts';
import { showCover } from './loading-cover.ts';
import { findLatestMoment, saveMomentForVisitor, unpackMoment } from './saved-moments.ts';
import type { StoredMoment } from './saved-moments.ts';
import { drawPanelIfOpen, openPanelAt, togglePanel } from './settings-panel.ts';
import { showNotice } from './sill.ts';

export async function saveMomentAndTell(): Promise<void> {
  if (!runningPlayer()) return;
  try {
    await saveMomentForVisitor();
  } catch (e) {
    pauseForDialog(true);
    await tell({
      title: 'The moment was not saved',
      text:
        errorName(e) === 'QuotaExceededError'
          ? 'This browser has no room left. Delete older moments or downloaded games, then try again.'
          : 'Something went wrong. Try again.',
    });
    pauseForDialog(false);
    return;
  }
  announce('Moment saved');
  showNotice('Moment saved.', { action: ['See them', () => openPanelAt('Saves')] });
  drawPanelIfOpen('Saves');
}

export async function returnToMoment(stored: StoredMoment): Promise<void> {
  if (stored.build !== (await buildId())) {
    await tell({
      title: 'This moment can’t be opened',
      text: 'It was saved by another version of the emulator. The game’s own saves still work.',
    });
    return;
  }
  const isStillWanted = currentVisit();
  const moment = await unpackMoment(stored);
  if (!isStillWanted()) return;
  if (!moment) {
    await tell({
      title: 'This moment can’t be opened',
      text: 'What this browser kept of it is damaged. The game’s own saves still work.',
    });
    return;
  }
  togglePanel(false);
  showCover('starting');
  try {
    if (await runGame(moment, isStillWanted)) showNotice('Back at the saved moment.');
  } catch (e) {
    if (isStillWanted()) reportFailure(e);
  }
}

export async function returnToLatestMoment(): Promise<void> {
  const latest = await findLatestMoment(state.game);
  if (latest) await returnToMoment(latest);
  else announce('No saved moment yet. B saves one.');
}
