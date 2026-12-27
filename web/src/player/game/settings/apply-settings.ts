import type { Player } from '../../../emulator/player/player.ts';
import { setVolume } from '../../../emulator/player/speaker.ts';
import { waitForBrightPicture } from '../../games/bright-picture.ts';
import { ask } from '../../interface/dialog.ts';
import { changeSetting, settings } from '../../settings.ts';
import type { Setting, Settings } from '../../settings.ts';
import { updateButtonHints } from '../controller-assignments.ts';
import { showFrameRate } from '../frame-rate.ts';
import { applyKeypadSetting, layOutGameView } from '../game-layout.ts';
import { restartGame } from '../game-session.ts';
import { isPanelOpen, pictureTurn, runningPlayer, state } from '../game-state.ts';
import { vibrateForKey } from '../key-presses.ts';
import { drawPanel } from '../settings-panel.ts';
import { labelSoftKeys } from '../sill.ts';
import { updateSoundButton } from '../toolbar.ts';
import { updateComparison } from '../upscaler-comparison.ts';

const FIRST_PICTURE_TIMEOUT_MS = 4000;
const NEEDS_RESTART: readonly Setting[] = ['maker', 'screen', 'midlet'];
export const RESTART_WARNING =
  'The game goes back to its first screen. What you did since its last save is lost; saved moments stay.';

const applyStickSettings = () => state.library?.applyStickSettings();

function restartFromSettings() {
  void restartGame()
    .then(() => firstPictureWorthSeeing(state.player))
    .then(() => runningPlayer()?.pause(isPanelOpen()));
}

const EFFECTS: Partial<Record<Setting, () => void>> = {
  volume: () => {
    setVolume(settings.volume);
    updateSoundButton();
  },
  keypad: applyKeypadSetting,
  fit: layOutGameView,
  tick: vibrateForKey,
  dead: applyStickSettings,
  diagonals: applyStickSettings,
  pad: () => {
    applyStickSettings();
    updateButtonHints();
  },
  stats: () => showFrameRate(null),
  turn: turnPicture,
  bend: turnPicture,
  look: () => state.player?.setPicture({ upscaler: settings.look }),
  speed: () => state.player?.configure({ speed: settings.speed }),
  frameMs: () => state.player?.configure({ frameMs: settings.frameMs }),
  background: () => state.player?.configure({ runsInBackground: settings.background }),
  swift: () => state.player?.configure({ mayUseFullCpu: settings.swift }),
};

function turnPicture() {
  if (!state.player) return;
  state.player.setTurn(pictureTurn(), !settings.bend);
  labelSoftKeys();
  layOutGameView();
  updateComparison();
}

export function applySetting(name: Setting): void {
  EFFECTS[name]?.();
  if (state.player && NEEDS_RESTART.includes(name)) restartFromSettings();
}

export async function chooseSetting<K extends Setting>(name: K, value: Settings[K]): Promise<void> {
  const losesProgress = NEEDS_RESTART.includes(name) && runningPlayer() && String(settings[name]) !== String(value);
  if (
    losesProgress &&
    !(await ask({
      title: 'Start the game again?',
      text: `This change needs it. ${RESTART_WARNING}`,
      yes: 'Start again',
    }))
  )
    return;
  changeSetting(name, value);
  applySetting(name);
  drawPanel();
}

function firstPictureWorthSeeing(player: Player | null): Promise<void> {
  return new Promise((resolve) => {
    if (!player || player.isShownByPage) {
      resolve();
      return;
    }
    const timeout = setTimeout(resolve, FIRST_PICTURE_TIMEOUT_MS);
    player.on(
      'detailedPicture',
      () =>
        void waitForBrightPicture(player).then(() => {
          clearTimeout(timeout);
          resolve();
        }),
      { once: true },
    );
  });
}
