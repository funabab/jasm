import { FormLetters } from '../../emulator/controls/form-letters.ts';
import { createButtonHint } from '../../shared/button-marks.ts';
import { ignoreHeldButtons, releaseControllerKeys } from './controller-keys.ts';
import { state } from './game-state.ts';

export const formLetters = new FormLetters({
  phoneScreens: () => state.phoneScreens,
  type: (character) => state.player?.typeCharacter(character),
  releaseKeys: releaseControllerKeys,
  ignoreHeldButtons,
  createHint: createButtonHint,
});
