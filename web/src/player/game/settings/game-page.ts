import { h } from '../../../shared/elements.ts';
import type { Child } from '../../../shared/elements.ts';
import { ask } from '../../interface/dialog.ts';
import { formatScreenSize, createScreenSizeList } from '../../interface/screen-size-choice.ts';
import { settings } from '../../settings.ts';
import { restartGame } from '../game-session.ts';
import { pictureTurn, state } from '../game-state.ts';
import { togglePanel } from '../settings-panel.ts';
import { chooseSetting, RESTART_WARNING } from './apply-settings.ts';
import { languageChoice } from './language-choice.ts';
import { choice, explanation, moreSettings, onOffSwitch, settingButton } from './setting-controls.ts';

function programChoice(): Child[] {
  const { programs } = state;
  if (programs.length < 2) return [];
  return [
    choice(
      'midlet',
      programs.map(({ number, description }, i) => [
        i ? number : 0,
        description.split(',')[0]?.trim() || `Program ${number}`,
      ]),
      'Program',
    ),
    explanation('This file holds more than one. The game starts again.'),
  ];
}

function screenSizeChoice() {
  const useButton: HTMLButtonElement = settingButton('resize', 'Start again at this size', () => {
    if (list.value) void chooseSetting('screen', list.value);
  });
  useButton.hidden = true;
  const list = createScreenSizeList({
    first: [['auto', `Automatic, ${formatScreenSize(state.ownScreen)}`]],
    value: settings.screen,
    label: 'Screen size',
    id: 'screen',
    change: (size) => {
      useButton.hidden = size === settings.screen;
    },
  });
  return h('fieldset.sized', null, h('legend', null, 'Screen size'), list.el, useButton);
}

async function confirmStartingOver() {
  if (!(await ask({ title: 'Start over?', text: RESTART_WARNING, yes: 'Start over', isDestructive: true }))) return;
  togglePanel(false);
  void restartGame();
}

export const gamePage = (): Child[] => [
  ...languageChoice(),
  ...programChoice(),
  choice(
    'speed',
    [
      [0.5, 'Half'],
      [1, 'Normal'],
      [2, 'Double'],
      [4, '4×'],
    ],
    'Speed',
  ),
  choice(
    'maker',
    [
      [0, 'Automatic'],
      [4, 'Nokia'],
      [1, 'Siemens'],
      [2, 'Motorola'],
    ],
    'Phone',
  ),
  explanation('Whose keys the game expects. Try another if the arrows or soft keys do nothing. The game starts again.'),
  screenSizeChoice(),
  explanation('Automatic is the size this game was made for.'),
  choice(
    'turn',
    [
      ['auto', 'Automatic'],
      ['none', 'Not turned'],
      ['ccw', 'To the left'],
      ['cw', 'To the right'],
    ],
    'Turn the picture',
  ),
  explanation(
    state.uprightTurn
      ? `This game was drawn for a phone held sideways. Automatic turns it to the ${state.uprightTurn === 'cw' ? 'right' : 'left'}.`
      : 'For games that were drawn for a phone held sideways.',
  ),
  pictureTurn() && onOffSwitch('bend', 'Turn the arrows and digits with it'),
  h(
    'div.row2',
    null,
    settingButton('over', 'Start over', confirmStartingOver),
    settingButton('leave', 'Leave game', () => state.library?.leaveGame()),
  ),
  moreSettings(
    'Game',
    choice(
      'frameMs',
      [
        [0, 'Automatic'],
        [16, '60'],
        [33, '30'],
        [50, '20'],
        [66, '15'],
      ],
      'Frames a second',
    ),
    explanation('Fewer for games that run too fast.'),
    choice('maker', [[3, 'Older Motorola']], 'Other phones'),
    onOffSwitch('swift', 'Use the whole processor'),
    onOffSwitch('background', 'Run on when the page is hidden'),
  ),
];
