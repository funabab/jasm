import type { PlayerOptions, PlayerSettings, PlayerState } from '../types.ts';
import { labelIconButton } from './icons.ts';
import type { PlayerView } from './view.ts';

interface ToolbarState {
  state: PlayerState;
  settings: Readonly<PlayerSettings>;
  options: PlayerOptions;
  isFull: boolean;
  hasStorage: boolean;
}

const SHOWN_MS = 4000;

export function updateToolbar(
  { bar, buttons }: PlayerView,
  { state, settings, options, isFull, hasStorage }: ToolbarState,
): void {
  const isPaused = state === 'paused';
  const isSilent = settings.muted || settings.volume === 0;
  bar.hidden = options.controls === false || state === 'empty';
  labelIconButton(buttons.pause, isPaused ? 'play' : 'pause', isPaused ? 'Resume' : 'Pause');
  labelIconButton(buttons.sound, isSilent ? 'muted' : 'loud', isSilent ? 'Sound on' : 'Mute');
  labelIconButton(buttons.full, isFull ? 'small' : 'full', isFull ? 'Leave full screen' : 'Full screen');
  buttons.pause.disabled = buttons.keep.disabled = state !== 'running' && !isPaused;
  buttons.keep.hidden = !hasStorage;
  buttons.close.hidden = !options.drop;
}

export function showToolbarWhenTouched({ root, screen }: PlayerView): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  screen.addEventListener('pointerdown', () => {
    clearTimeout(timer);
    root.classList.add('jasm-awake');
    timer = setTimeout(() => root.classList.remove('jasm-awake'), SHOWN_MS);
  });
}
