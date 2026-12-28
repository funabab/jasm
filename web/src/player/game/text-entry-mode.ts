import { TextEntry } from '../../emulator/controls/text-entry.ts';
import { createButtonHint } from '../../shared/button-marks.ts';
import { $ } from '../../shared/dom.ts';
import { root } from './game-elements.ts';
import { state } from './game-state.ts';

export const textEntry = new TextEntry({
  root,
  button: $('#type', root),
  pickerPlace: $('.stage', root),
  player: () => state.player,
  createHint: createButtonHint,
});
