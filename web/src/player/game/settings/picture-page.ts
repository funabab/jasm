import { UPSCALER_OPTIONS } from '../../../emulator/picture/upscaler-options.ts';
import { controllerId } from '../../../shared/button-marks.ts';
import { createChooser } from '../../../shared/comparison.ts';
import { h } from '../../../shared/elements.ts';
import type { Child } from '../../../shared/elements.ts';
import { settings } from '../../settings.ts';
import { describeWholePixels } from '../game-layout.ts';
import { describeUpscaler } from '../upscaler-comparison.ts';
import { chooseSetting } from './apply-settings.ts';
import { choice, explanation, moreSettings, onOffSwitch, ownSettingsSwitch } from './setting-controls.ts';

export const picturePage = (): Child[] => [
  h(
    'fieldset',
    null,
    h('legend', null, 'Upscaler'),
    createChooser({
      items: UPSCALER_OPTIONS.map((option) => [option.id, option.name, option.by] as const),
      value: settings.look,
      label: 'Upscaler',
      focusIdPrefix: 'look',
      onChange: (upscaler) => void chooseSetting('look', upscaler),
    }),
  ),
  h('p.aside', { id: 'said', role: 'status' }, describeUpscaler()),
  h(
    'p.aside',
    { id: 'halved', hidden: true },
    controllerId()
      ? 'Left of the line is the original. Drag the line, or push the right stick sideways, to compare.'
      : 'Left of the line is the original. Drag the line to compare.',
  ),
  choice(
    'fit',
    [
      ['fill', 'Fill'],
      ['whole', 'Whole pixels'],
      ['half', 'Small'],
    ],
    'Size',
  ),
  explanation(settings.fit === 'half' ? 'Smaller than the room allows, with ground all round.' : describeWholePixels()),
  ownSettingsSwitch(),
  moreSettings('Picture', onOffSwitch('stats', 'Show frame rate')),
];
