import type { GameStats } from '../../emulator/messages.ts';
import { findUpscaler } from '../../emulator/picture/upscaler-options.ts';
import { $ } from '../../shared/dom.ts';
import { settings } from '../settings.ts';

const element = $('#stats');

export function showFrameRate(stats: GameStats | null): void {
  element.hidden = !settings.stats;
  if (!settings.stats) return;
  if (!stats) {
    element.textContent = '…';
    return;
  }
  const { fps, load, upscaler, upscalerMs } = stats;
  const parts = [`${Math.round(fps)} fps`, `${Math.round(load * 100)}% busy`];
  if (upscalerMs)
    parts.push(`${findUpscaler(upscaler)?.name} ${upscalerMs < 5 ? 'under 5' : Math.round(upscalerMs)} ms`);
  element.textContent = parts.join(' · ');
}
