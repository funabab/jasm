import type { GameState } from '../../../web/src/emulator/messages.ts';
import type { Player } from '../../../web/src/emulator/player/player.ts';
import type { Bytes } from '../../../web/src/shared/bytes.ts';
import { errorOfKind } from './errors.ts';
import type { JasmError } from './jasm-error.ts';
import type { PlayerInput } from './input.ts';
import type { PlayerView } from './view.ts';

export interface GameFollower {
  input: PlayerInput;
  isCurrent(): boolean;
  show(): void;
  layOut(): void;
  redrawPicturePage(): void;
  labelSoftKeys(labels: readonly [left: string, right: string]): void;
  end(error: JasmError | null): void;
  keepSave(save: Bytes): void;
  tellLink(url: string): void;
  tellFrameRate(fps: number): void;
}

const SHOW_AFTER_OPENING_MS = 400;

export function labelSoftKeys(
  { soft }: PlayerView,
  game: Player | null,
  [left, right]: readonly [string, string],
): void {
  const labels = game?.turnsKeys ? [right, left] : [left, right];
  for (const [i, button] of [soft.left, soft.right].entries()) {
    const label = labels[i] ?? '';
    const side = i ? 'Right' : 'Left';
    button.textContent = label;
    button.setAttribute('aria-label', `${side} soft key${label ? `: ${label}` : ''}`);
  }
}

function endOf({ errorKind, fault }: GameState): JasmError | null {
  if (errorKind === 'game-ended' || !fault) return null;
  return errorOfKind(errorKind, fault);
}

export function followGame(game: Player, follower: GameFollower): void {
  const { input } = follower;
  const whileCurrent =
    <Event>(react: (event: Event) => void) =>
    (event: Event) => {
      if (follower.isCurrent()) react(event);
    };
  const show = whileCurrent(() => follower.show());
  game.on('firstPicture', show, { once: true });
  game.on('phoneScreen', show, { once: true });
  game.on(
    'opened',
    whileCurrent(() => {
      follower.layOut();
      setTimeout(show, SHOW_AFTER_OPENING_MS);
    }),
  );
  game.on(
    'state',
    whileCurrent((state) => {
      follower.labelSoftKeys([state.leftSoftKey ?? '', state.rightSoftKey ?? '']);
      if (state.fault || state.hasEnded) follower.end(endOf(state));
    }),
  );
  game.on(
    'letterTyping',
    whileCurrent((availability) => input.typing.handleAvailability(availability)),
  );
  game.on(
    'phoneScreen',
    whileCurrent(() => input.formLetters.updateCapitals()),
  );
  game.on(
    'press',
    whileCurrent(({ name, down }) => input.light(name, down)),
  );
  game.on(
    'vibrate',
    whileCurrent(({ ms }) => input.vibrateForGame(ms)),
  );
  game.on('upscaler', whileCurrent(follower.redrawPicturePage));
  game.on(
    'stats',
    whileCurrent(({ fps }) => follower.tellFrameRate(fps)),
  );
  game.on(
    'openUrl',
    whileCurrent(({ url }) => {
      if (/^https?:/.test(url) && URL.canParse(url)) follower.tellLink(url);
    }),
  );
  game.on('save', ({ data }) => follower.keepSave(data));
}
