import type { Game } from '../../emulator/games/game.ts';
import { startSound, isSilencedByBrowser, onSpeakerChange } from '../../emulator/player/speaker.ts';
import { $ } from '../../shared/dom.ts';
import { setIcons } from '../../shared/elements.ts';
import { coarsePointer } from '../../shared/media-queries.ts';
import { changeSetting, settings } from '../settings.ts';
import { updateButtonHints } from './controller-assignments.ts';
import { restoreDisplayLock } from '../../shared/display-lock.ts';
import { announce, focusGame, holder, root, toolbar } from './game-elements.ts';
import { applyKeypadSetting, layOutGameView, toggleFullScreen } from './game-layout.ts';
import { isPanelOpen, runningPlayer, state } from './game-state.ts';
import type { LibraryHooks } from './game-state.ts';
import { saveMomentAndTell } from './moment-actions.ts';
import { recordPlay, saveLastPlace } from './saved-moments.ts';
import { drawPanelIfOpen, registerSettingsPages, togglePanel } from './settings-panel.ts';
import { applySetting } from './settings/apply-settings.ts';
import { controlsPage } from './settings/controls-page.ts';
import { gamePage } from './settings/game-page.ts';
import { picturePage } from './settings/picture-page.ts';
import { savesPage } from './settings/saves-page.ts';
import { ownSettingsSwitch, percentSlider } from './settings/setting-controls.ts';
import { textEntry } from './text-entry-mode.ts';
import { pauseButton, reactToMouse, showToolbarForNow, soundButton, updateSoundButton } from './toolbar.ts';
import { setUpTouchKeys } from './touch-keys.ts';

export { handleControllerChange, handleControllerInput } from './controller-input.ts';
export { closeGame, glassRect, hideGameView, LIBRARY_TITLE, prepareGame, revealGame } from './entering-and-leaving.ts';
export { layOutGameView, leaveFullScreen } from './game-layout.ts';
export { startGame } from './game-session.ts';
export { pauseForDialog } from './game-state.ts';
export { handleBlur, handleKeyDown, handleKeyUp } from './keyboard-input.ts';

const DEFAULT_VOLUME = 0.8;

export const isGameOpen = (): boolean => state.isOpen;
export const openGame = (): Game | null => state.game;

export function setUpGameView(library: LibraryHooks): void {
  state.library = library;
  registerSettingsPages({
    Game: gamePage,
    Saves: savesPage,
    Controls: controlsPage,
    Picture: picturePage,
    Sound: () => [percentSlider('volume', 'Volume', 0, 1), ownSettingsSwitch()],
  });
  setUpTouchKeys();
  setIcons(root);
  setUpToolbar(library);
  setUpSoundButton();
  setUpFullScreen();
  saveWhenPageIsLeft();
  coarsePointer.addEventListener('change', layOutGameView);
  root.addEventListener('pointerdown', showKeypadAgainOnTouch);
  root.addEventListener('pointermove', reactToMouse);
  textEntry.onChange = () => {
    showToolbarForNow();
    layOutGameView();
    announce(textEntry.isOn ? 'Keys are letters now' : 'Keys are game keys again');
  };
  updateSoundButton();
  applyKeypadSetting();
  updateButtonHints();
}

function setUpToolbar(library: LibraryHooks) {
  $('#leave').onclick = () => library.leaveGame();
  pauseButton.onclick = () => {
    const player = runningPlayer();
    if (isPanelOpen()) togglePanel(false);
    else player?.pause(!player.isPaused);
  };
  $('#keep').onclick = () => saveMomentAndTell();
  $('#keyset').onclick = () => {
    changeSetting('keypad', settings.keypad === 'none' ? 'all' : 'none');
    applySetting('keypad');
    drawPanelIfOpen();
  };
  $('#tune').onclick = () => togglePanel();
  $('#full').onclick = toggleFullScreen;
  toolbar.addEventListener('focusin', showToolbarForNow);
  toolbar.addEventListener('click', (e) => {
    const isMouseClick = e.detail > 0;
    if (isMouseClick) setTimeout(returnFocusToGame);
  });
}

function returnFocusToGame() {
  const { activeElement } = document;
  if (toolbar.contains(activeElement) && activeElement !== textEntry.field) focusGame();
}

function setUpSoundButton() {
  let wasSilentBeforePress = false;
  for (const type of ['pointerdown', 'keydown'])
    soundButton.addEventListener(type, () => {
      wasSilentBeforePress = isSilencedByBrowser();
    });
  onSpeakerChange(updateSoundButton);
  soundButton.onclick = () => {
    const onlyWaitsForClick = (wasSilentBeforePress || isSilencedByBrowser()) && settings.volume > 0;
    wasSilentBeforePress = false;
    if (onlyWaitsForClick) {
      startSound();
      return;
    }
    changeSetting('volume', settings.volume ? 0 : DEFAULT_VOLUME);
    applySetting('volume');
    drawPanelIfOpen();
  };
}

function setUpFullScreen() {
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement) state.isOnItsSide = false;
    layOutGameView();
  });
  for (const type of ['focusin', 'focusout'])
    holder.addEventListener(type, () => {
      if (state.isOnItsSide) setTimeout(layOutGameView);
    });
}

function saveWhenPageIsLeft() {
  const save = () => {
    if (!runningPlayer()) return;
    void recordPlay();
    void saveLastPlace();
  };
  addEventListener('pagehide', save);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) save();
    else restoreDisplayLock();
  });
}

function showKeypadAgainOnTouch(e: PointerEvent) {
  if (e.pointerType !== 'touch' || !state.isControllerUsed) return;
  state.isControllerUsed = false;
  layOutGameView();
}
