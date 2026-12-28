import { putUserData } from '../../emulator/games/download-cache.ts';
import type { Game } from '../../emulator/games/game.ts';
import type { Player } from '../../emulator/player/player.ts';
import * as store from '../../emulator/storage/database.ts';
import { $ } from '../../shared/dom.ts';
import { errorName } from '../../shared/errors.ts';
import { waitForBrightPicture } from '../games/bright-picture.ts';
import { settings } from '../settings.ts';
import { keepDisplayOn } from '../../shared/display-lock.ts';
import { formLetters } from './form-letters.ts';
import { showFrameRate } from './frame-rate.ts';
import { announce, root } from './game-elements.ts';
import { layOutGameView } from './game-layout.ts';
import { isPanelOpen, isTabOpen, state } from './game-state.ts';
import { lightKey, vibrateForGame } from './key-presses.ts';
import { uncoverPlayer } from './loading-cover.ts';
import { hideNotice, hideNoticeSoon, labelSoftKeys, showNotice } from './sill.ts';
import { textEntry } from './text-entry-mode.ts';
import { showToolbarForNow, updatePauseButton } from './toolbar.ts';
import { describeUpscaler, updateComparison } from './upscaler-comparison.ts';

const UNCOVER_AFTER_OPENING_MS = 400;

export function followPlayer(player: Player): void {
  const isCurrent = () => player === state.player;
  uncoverWithFirstPicture(player);
  followPhoneRequests(player);
  player.on('letterTyping', (availability) => {
    if (isCurrent()) textEntry.handleAvailability(availability);
  });
  player.on('phoneScreen', () => {
    if (!isCurrent()) return;
    formLetters.updateCapitals();
    labelSoftKeys();
  });
  player.on('state', ({ leftSoftKey, rightSoftKey }) => labelSoftKeys([leftSoftKey, rightSoftKey]));
  player.on('upscaler', () => {
    if (!isCurrent() || !isTabOpen('Picture')) return;
    $('#said').textContent = describeUpscaler();
    updateComparison();
  });
  player.on('stats', (stats) => {
    if (isCurrent()) showFrameRate(stats);
  });
  player.on('pause', ({ on }) => {
    if (isCurrent()) keepDisplayOn(!on);
    showPaused(player, on);
  });
  player.on('press', ({ name, down }) => {
    lightKey(name, down);
    if (down && !player.isPaused) hideNoticeSoon();
  });
}

function uncoverWithFirstPicture(player: Player) {
  const uncover = () => uncoverPlayer(player);
  player.on('opened', () => {
    layOutGameView();
    setTimeout(uncover, UNCOVER_AFTER_OPENING_MS);
  });
  player.on('firstPicture', uncover, { once: true });
  player.on('phoneScreen', uncover, { once: true });
  player.on(
    'detailedPicture',
    () =>
      void waitForBrightPicture(player).then(() => {
        player.isShownByPage = true;
      }),
    { once: true },
  );
}

function followPhoneRequests(player: Player) {
  player.on('vibrate', ({ ms }) => {
    if (!settings.rumble) return;
    state.library?.vibrateController(ms);
    vibrateForGame(ms);
  });
  player.on('openUrl', ({ url }) => {
    if (!/^https?:/.test(url) || !URL.canParse(url)) return;
    const text = `The game wanted to open ${new URL(url).hostname}`;
    showNotice(text + '.');
    announce(text);
  });
}

function showPaused(player: Player, isPaused: boolean) {
  root.classList.toggle('held', isPaused);
  updatePauseButton(isPaused);
  if (!isPanelOpen()) {
    if (isPaused) showNotice('Paused.', { action: ['Resume', () => player.pause(false)], isLasting: true });
    else hideNotice();
  }
  showToolbarForNow();
  announce(isPaused ? 'Paused' : 'Playing');
}

export function keepSaves(player: Player, game: Game, isStorageReadable: boolean): void {
  let hasWarned = false;
  const warn = (text: string) => {
    if (hasWarned || player !== state.player) return;
    hasWarned = true;
    showNotice(text);
    announce(text);
  };
  if (!isStorageReadable) {
    player.on('opened', () =>
      warn('This browser gives no access to its storage. What you do in this game is not kept.'),
    );
    return;
  }
  player.on('save', ({ data }) => {
    putUserData('saves', game.id, data).then(store.requestPersistence, (e: unknown) =>
      warn(
        errorName(e) === 'QuotaExceededError'
          ? 'This browser has no room left, so the game’s own save is not kept.'
          : 'The game’s own save could not be kept.',
      ),
    );
  });
}
