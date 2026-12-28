import { findUpscaler, UPSCALER_OPTIONS } from '../../emulator/picture/upscaler-options.ts';
import { createDivider } from '../../shared/comparison.ts';
import { findElement } from '../../shared/dom.ts';
import { h } from '../../shared/elements.ts';
import { boxOnScreen } from '../../shared/focus-navigation.ts';
import { settings } from '../settings.ts';
import { holder, settingsPanel } from './game-elements.ts';
import { isTabOpen, runningPlayer, state } from './game-state.ts';

const CONTROLLER_STEP = 0.03;

const area = h('div.halves', { hidden: true });
const placeDivider = createDivider(area, 'The line between the original and the upscaled picture', showOriginalShare);

function showOriginalShare(share: number) {
  state.player?.setPicture({ originalShare: share });
}

export const isComparing = (): boolean => !area.hidden;

export function moveDivider(direction: 'left' | 'right'): void {
  const share = +(findElement('.divider', area)?.getAttribute('aria-valuenow') ?? 0) / 100;
  const moved = Math.min(1, Math.max(0, share + (direction === 'left' ? -CONTROLLER_STEP : CONTROLLER_STEP)));
  placeDivider(moved);
  showOriginalShare(moved);
}

function canCompare(): boolean {
  const player = runningPlayer();
  return (
    isTabOpen('Picture') &&
    !!player &&
    settings.look !== 'pixels' &&
    player.info.upscaler !== 'pixels' &&
    !findElement('.ps:not([hidden])', holder)
  );
}

function middleOfVisiblePicture(): number {
  const picture = boxOnScreen(area);
  const panel = boxOnScreen(settingsPanel);
  const isPanelBesidePicture = panel.left > picture.left && panel.top < picture.top + picture.height / 2;
  const right = isPanelBesidePicture ? Math.min(picture.right, panel.left) : picture.right;
  return (right - picture.left) / 2 / picture.width;
}

export function updateComparison(): void {
  const isOn = canCompare();
  const explanation = findElement('#halved');
  if (explanation) explanation.hidden = !isOn;
  if (isOn === isComparing()) return;
  area.hidden = !isOn;
  if (!isOn) {
    showOriginalShare(0);
    return;
  }
  holder.after(area);
  const middle = middleOfVisiblePicture();
  placeDivider(middle);
  showOriginalShare(middle);
}

export function describeUpscaler(): string {
  const { upscaler, fallbackReason } = state.player?.info ?? {};
  const chosen = findUpscaler(settings.look) ?? UPSCALER_OPTIONS[0];
  if (fallbackReason && upscaler !== settings.look) {
    const shownName = findUpscaler(upscaler)?.name;
    return fallbackReason === 'slow'
      ? `This device cannot keep up with ${chosen.name}, so ${shownName} is shown.`
      : `${chosen.name} does not work in this browser, so ${shownName} is shown.`;
  }
  return chosen.by ? `${chosen.short} By ${chosen.by}.` : chosen.short;
}
