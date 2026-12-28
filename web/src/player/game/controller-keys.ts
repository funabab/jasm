import { ControllerKeys } from '../../emulator/controls/controller-mapping.ts';
import { settings } from '../settings.ts';
import { state } from './game-state.ts';
import { pressKey } from './key-presses.ts';

const controllerKeys = new ControllerKeys(
  () => settings,
  (key, isDown) => pressKey(key, 'pad', isDown),
);

export const ignoreHeldButtons = (): void => controllerKeys.ignoreHeldButtons();
export const pressHeldButtons = (heldSince: ReadonlyMap<string, number>): void => controllerKeys.hold(heldSince);
export function releaseControllerKeys(): void {
  controllerKeys.releaseAll();
  state.player?.keyPresser.releaseAll();
}
