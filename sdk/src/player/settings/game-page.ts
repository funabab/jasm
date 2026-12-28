import { PHONE_SCREENS } from '../../../../web/src/emulator/discovery/phone-screen-sizes.ts';
import { isString } from '../../../../web/src/shared/guards.ts';
import type { Child } from '../../../../web/src/shared/elements.ts';
import type { ScreenSize } from '../../types.ts';
import type { PlayerHost } from '../host.ts';
import { action, confirmedAction, hint, list, segments, slider } from './controls.ts';

const WHAT_IS_LOST = 'What you did since the game last saved is lost.';
const isScreenSize = (v: unknown): v is ScreenSize => isString(v) && /^\d+x\d+$/.test(v);
const SCREEN_SIZES = PHONE_SCREENS.filter(isScreenSize);

function volumeSlider(host: PlayerHost) {
  const value = host.settings.muted ? 0 : Math.round(host.settings.volume * 100);
  return slider('Volume', { value, min: 0, max: 100, focus: 'volume' }, (percent) =>
    host.chooseSettings({ volume: percent / 100, muted: false }),
  );
}

const programList = (host: PlayerHost) =>
  list(
    host,
    'program',
    'Program',
    host.programs.map(({ number, description }, i) => [
      i ? number : 0,
      description.split(',')[0]?.trim() || `Program ${number}`,
    ]),
  );

export const gamePage = (host: PlayerHost): Child[] => [
  volumeSlider(host),
  segments(host, 'speed', 'Speed', [
    [0.5, 'Half'],
    [1, 'Normal'],
    [2, 'Double'],
  ]),
  list(host, 'frameRate', 'Frames a second', [
    [0, 'Automatic'],
    [60, '60'],
    [30, '30'],
    [20, '20'],
    [15, '15'],
  ]),
  host.programs.length > 1 && programList(host),
  list(host, 'phone', 'Phone', [
    ['auto', 'Automatic'],
    ['nokia', 'Nokia'],
    ['siemens', 'Siemens'],
    ['motorola', 'Motorola'],
    ['old-motorola', 'Older Motorola'],
  ]),
  hint('Whose keys the game expects. Try another if the arrows or soft keys do nothing.'),
  list(host, 'screen', 'Screen size', [
    ['auto', 'Automatic'],
    ...SCREEN_SIZES.map((size) => [size, size.replace('x', ' × ')] as const),
  ]),
  host.needsRestart
    ? newStart(host)
    : confirmedAction(
        'Start over',
        { question: WHAT_IS_LOST, confirm: 'Start over', focus: 'over' },
        host.restartForVisitor,
      ),
];

const newStart = (host: PlayerHost): Child[] => [
  hint(`This change needs a new start of the game. ${WHAT_IS_LOST}`),
  action('Start again', host.restartForVisitor, 'over'),
];
