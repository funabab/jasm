import { isSilencedByBrowser } from '../../emulator/player/speaker.ts';
import { $ } from '../../shared/dom.ts';
import { dissolve } from '../../shared/dither.ts';
import { setIcon } from '../../shared/elements.ts';
import { settings } from '../settings.ts';
import { arrowRing, cover, digitKeys, keypad, root, toolbar } from './game-elements.ts';
import { isPanelOpen, state } from './game-state.ts';
import { textEntry } from './text-entry-mode.ts';

const HIDE_AFTER_MS = 2000;
const TOP_EDGE_HEIGHT = 96;
const NEAR_KEYPAD_DISTANCE = 120;

export const pauseButton = $('#pause');
export const soundButton = $('#loud');
let hideTimer: ReturnType<typeof setTimeout> | undefined;

export function showToolbar(durationMs = 300): void {
  if (!toolbar.classList.contains('away')) return;
  toolbar.classList.remove('away');
  dissolve(toolbar, true, durationMs);
}

export function showToolbarForNow(): void {
  showToolbar();
  clearTimeout(hideTimer);
  hideTimer = setTimeout(hideToolbar, HIDE_AFTER_MS);
}

function hideToolbar() {
  if (!state.isOpen || root.classList.contains('phone')) return;
  const isNeeded =
    isPanelOpen() ||
    textEntry.isOn ||
    state.player?.isPaused ||
    !cover.classList.contains('gone') ||
    toolbar.contains(document.activeElement);
  if (isNeeded) {
    hideTimer = setTimeout(hideToolbar, HIDE_AFTER_MS);
    return;
  }
  toolbar.classList.add('away');
  dissolve(toolbar, false, 420);
}

export function reactToMouse(e: PointerEvent): void {
  if (e.pointerType !== 'mouse' || root.classList.contains('phone')) return;
  if (e.clientY < TOP_EDGE_HEIGHT) showToolbarForNow();
  const ring = arrowRing.getBoundingClientRect();
  const digits = digitKeys.getBoundingClientRect();
  const distance = Math.hypot(
    Math.max(Math.min(ring.left, digits.left) - e.clientX, 0, e.clientX - Math.max(ring.right, digits.right)),
    Math.max(Math.min(ring.top, digits.top) - e.clientY, 0, e.clientY - Math.max(ring.bottom, digits.bottom)),
  );
  keypad.classList.toggle('near', distance < NEAR_KEYPAD_DISTANCE);
}

function setToggle(button: HTMLElement, icon: string, action: string, shortcut: string) {
  setIcon(button, icon);
  button.setAttribute('aria-label', action);
  button.title = `${action} (${shortcut})`;
}

export const updatePauseButton = (isPaused: boolean): void =>
  setToggle(pauseButton, isPaused ? 'play' : 'pause', isPaused ? 'Resume' : 'Pause', 'P');

export function updateSoundButton(): void {
  const isAudible = settings.volume && !isSilencedByBrowser();
  setToggle(soundButton, isAudible ? 'loud' : 'muted', isAudible ? 'Mute' : 'Sound on', 'M');
}
