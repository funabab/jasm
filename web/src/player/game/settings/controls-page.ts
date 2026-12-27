import { controllerId } from '../../../shared/button-marks.ts';
import type { Child } from '../../../shared/elements.ts';
import { coarsePointer } from '../../../shared/media-queries.ts';
import { ask } from '../../interface/dialog.ts';
import { changeSetting, DEFAULT_SETTINGS, gameHasOwnSettings } from '../../settings.ts';
import { drawPanel } from '../settings-panel.ts';
import { chooseSetting } from './apply-settings.ts';
import { controllerCard } from './controller-card.ts';
import { keyboardTable } from './keyboard-assignment.ts';
import {
  choice,
  explanation,
  moreSettings,
  onOffSwitch,
  optionGroup,
  ownSettingsSwitch,
  percentSlider,
  settingButton,
} from './setting-controls.ts';

let device: 'pad' | 'keyboard' = 'pad';
export const isShowingController = (): boolean => !!controllerId() && device === 'pad';

const deviceChoice = () =>
  optionGroup({
    options: [
      ['pad', 'Controller'],
      ['keyboard', 'Keyboard'],
    ],
    isChosen: (value) => value === device,
    onChoose: (value) => {
      device = value;
      drawPanel();
    },
    idPrefix: 'board',
    label: 'Controls of',
  });

const diagonalsChoice = () =>
  choice(
    'diagonals',
    [
      ['arrows', 'Two arrows'],
      ['numbers', '1 3 7 9'],
      ['off', 'None'],
    ],
    'Diagonals',
  );

const keypadChoice = () =>
  choice(
    'keypad',
    [
      ['all', 'All'],
      ['few', 'Without digits'],
      ['none', 'None'],
    ],
    'Keypad on the screen',
  );

const keyVibrationChoice = () =>
  choice(
    'tick',
    [
      [0, 'Off'],
      [12, 'Light'],
      [25, 'Strong'],
    ],
    'Vibrate when a key is pressed',
  );

async function confirmReset() {
  if (
    !(await ask({
      title: 'Reset the controls?',
      text: `The keyboard and the controller go back to the keys they came with, for ${gameHasOwnSettings() ? 'this game' : 'every game'}.`,
      yes: 'Reset',
      isDestructive: true,
    }))
  )
    return;
  changeSetting('keyboard', DEFAULT_SETTINGS.keyboard);
  void chooseSetting('pad', DEFAULT_SETTINGS.pad);
}

const resetButton = () => settingButton('reset', 'Reset controls', confirmReset);

const controllerPage = (): Child[] => [
  deviceChoice(),
  controllerCard(),
  onOffSwitch(
    'rumble',
    coarsePointer.matches ? 'Vibrate when the game does' : 'Rumble the controller when the game vibrates',
  ),
  diagonalsChoice(),
  resetButton(),
  ownSettingsSwitch(),
  moreSettings('Controls', percentSlider('dead', 'Stick travel before it counts', 0.1, 0.8)),
];

function keyboardPage(): Child[] {
  const hasController = !!controllerId();
  return [
    hasController && deviceChoice(),
    coarsePointer.matches && 'vibrate' in navigator && keyVibrationChoice(),
    keypadChoice(),
    !hasController && explanation('To use a controller, connect it and press a button on it.'),
    keyboardTable(),
    explanation('Choose a key to change it.'),
    !hasController && diagonalsChoice(),
    resetButton(),
    ownSettingsSwitch(),
  ];
}

export const controlsPage = (): Child[] => (isShowingController() ? controllerPage() : keyboardPage());
