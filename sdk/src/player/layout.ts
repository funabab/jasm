import type { Pair } from '../../../web/src/emulator/player/rotation.ts';
import { usesFingers } from './host.ts';
import type { PlayerHost } from './host.ts';

const WIDE_ENOUGH_FOR_SETTINGS_BESIDE = 560;
const HIGHEST_LAYER = '2147483647';

function wholePixelsWidth([width, height]: Pair, stage: HTMLElement, isBounded: boolean): number {
  const room = stage.getBoundingClientRect();
  const scale = Math.min(room.width / width, isBounded ? room.height / height : Infinity) * devicePixelRatio;
  return (Math.max(1, Math.floor(scale)) * width) / devicePixelRatio;
}

const stageWidthAcross = ([width, height]: Pair, room: DOMRect) =>
  Math.round(Math.min(room.width / 2, (room.height * width) / height));

export function needsKeypad({ settings }: PlayerHost, isControllerUsed: boolean): boolean {
  if (settings.keypad !== 'auto') return settings.keypad === 'on';
  return usesFingers() && !isControllerUsed;
}

export function layOutPlayer(host: PlayerHost, isBounded: boolean, size: Pair, isControllerUsed: boolean): void {
  const { root, screen, stage, arrows, digits, soft } = host.view;
  const { settings, isSettingsOpen, isFull } = host;
  const hasKeypad = needsKeypad(host, isControllerUsed);
  const room = root.getBoundingClientRect();
  const isAcross = isBounded && room.width > room.height;
  for (const [name, isOn] of Object.entries({
    'jasm-touch': hasKeypad,
    'jasm-fill': isBounded,
    'jasm-full': isFull,
    'jasm-across': isAcross,
    'jasm-tuning': isSettingsOpen,
    'jasm-wide': room.width >= WIDE_ENOUGH_FOR_SETTINGS_BESIDE,
  }))
    root.classList.toggle(name, isOn);
  root.style.zIndex = isFull ? HIGHEST_LAYER : '';
  const isEmpty = root.dataset.state === 'empty';
  const isKeypadShown = hasKeypad && !isEmpty && !isSettingsOpen;
  arrows.hidden = digits.hidden = !isKeypadShown;
  const hasLabels = !!(soft.left.textContent || soft.right.textContent);
  soft.row.hidden = isEmpty || isSettingsOpen || !(isKeypadShown || hasLabels);
  root.style.setProperty('--jasm-aspect', String(size[0] / size[1]));
  root.style.setProperty('--jasm-stage-width', `${stageWidthAcross(size, room)}px`);
  screen.dataset.size = settings.size;
  if (settings.size === 'whole')
    screen.style.setProperty('--jasm-whole', `${wholePixelsWidth(size, stage, isBounded)}px`);
}
