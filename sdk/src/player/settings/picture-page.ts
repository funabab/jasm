import { findUpscaler, UPSCALER_OPTIONS } from '../../../../web/src/emulator/picture/upscaler-options.ts';
import type { Child } from '../../../../web/src/shared/elements.ts';
import type { PlayerHost } from '../host.ts';
import { hint, list, segments } from './controls.ts';

function describeUpscaler({ game, settings }: PlayerHost): string {
  const reason = game?.info.fallbackReason;
  if (reason === 'slow') return 'This device is too slow for it here, so a simpler one is shown.';
  if (reason === 'cannot') return 'This browser cannot draw it, so a simpler one is shown.';
  return findUpscaler(settings.upscaler)?.short ?? '';
}

export const picturePage = (host: PlayerHost): Child[] => [
  list(
    host,
    'upscaler',
    'Upscaler',
    UPSCALER_OPTIONS.map(({ id, name }) => [id, name] as const),
  ),
  hint(describeUpscaler(host)),
  segments(host, 'size', 'Size', [
    ['fill', 'Fill'],
    ['whole', 'Whole'],
    ['small', 'Half'],
  ]),
  segments(host, 'turn', 'Turn', [
    ['none', 'Off'],
    ['left', 'Left'],
    ['right', 'Right'],
  ]),
];
