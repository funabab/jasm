import { inputName } from '../../../../web/src/emulator/player/gamepads.ts';
import {
  DEFAULT_CONTROLLER,
  DEFAULT_KEYBOARD,
  KEY_LABELS,
  keyboardKeyName,
  PHONE_KEYS,
} from '../../../../web/src/emulator/player/keys.ts';
import { h } from '../../../../web/src/shared/elements.ts';
import type { Child } from '../../../../web/src/shared/elements.ts';
import type { ControllerAction, PhoneKey } from '../../types.ts';
import { connectedController } from '../controllers.ts';
import { usesFingers } from '../host.ts';
import type { PlayerHost } from '../host.ts';
import { action, hint, segments } from './controls.ts';

type Device = 'keyboard' | 'controller';
export interface AwaitedKey {
  device: Device;
  action: ControllerAction;
}

const ACTION_LABELS: Record<ControllerAction, string> = { ...KEY_LABELS, fire: 'OK', pause: 'Settings', keep: 'Save' };

const inputsFor = (map: Record<string, ControllerAction>, wanted: ControllerAction): string[] =>
  Object.keys(map).filter((input) => map[input] === wanted);

export function assign<Action extends ControllerAction>(
  map: Readonly<Record<string, Action>>,
  input: string,
  wanted: Action,
): Record<string, Action> {
  const previousAction = map[input];
  const previousInputs = inputsFor(map, wanted).filter((other) => other !== input);
  const next: Record<string, Action> = { ...map, [input]: wanted };
  for (const other of previousInputs) delete next[other];
  const freeInput = previousInputs[0];
  const isLeftOut = previousAction && previousAction !== wanted && !inputsFor(next, previousAction).length;
  if (isLeftOut && freeInput) next[freeInput] = previousAction;
  return next;
}

export function assignKey(host: PlayerHost, { device, action: wanted }: AwaitedKey, input: string): void {
  const { keyboard, controller } = host.settings;
  if (device === 'controller') host.chooseSettings({ controller: assign(controller, input, wanted) });
  else if (wanted !== 'pause' && wanted !== 'keep') host.chooseSettings({ keyboard: assign(keyboard, input, wanted) });
}

export function controlsPage(
  host: PlayerHost,
  awaited: AwaitedKey | null,
  awaitKey: (key: AwaitedKey | null) => void,
): Child[] {
  const { settings } = host;
  const controller = connectedController();

  const keyButton = (device: Device, wanted: ControllerAction, names: string[]) => {
    const isAwaited = awaited?.device === device && awaited.action === wanted;
    const text = names.join(', ') || 'None';
    return h(
      'button',
      {
        type: 'button',
        'aria-pressed': isAwaited && 'true',
        'aria-label': `${ACTION_LABELS[wanted]}, ${device}: ${isAwaited ? 'press it now' : text}`,
        dataset: { focus: `${device} ${wanted}` },
        onclick: () => awaitKey(isAwaited ? null : { device, action: wanted }),
      },
      isAwaited ? 'Press it now' : text,
    );
  };
  const keyboardButton = (key: PhoneKey) =>
    keyButton('keyboard', key, inputsFor(settings.keyboard, key).map(keyboardKeyName));
  const controllerButton = (wanted: ControllerAction) => {
    const names = inputsFor(settings.controller, wanted).map((input) => inputName(input, controller?.id));
    return keyButton('controller', wanted, names);
  };
  const extraActions: ControllerAction[] = host.hasStorage ? ['pause', 'keep'] : ['pause'];

  return [
    segments(host, 'keypad', 'Keypad on the screen', [
      ['auto', 'Automatic'],
      ['on', 'On'],
      ['off', 'Off'],
    ]),
    segments(host, 'diagonals', 'Diagonals', [
      ['arrows', 'Two arrows'],
      ['numbers', '1 3 7 9'],
      ['off', 'None'],
    ]),
    usesFingers() &&
      'vibrate' in navigator &&
      segments(host, 'keyVibration', 'Vibrate for keys', [
        [0, 'Off'],
        [12, 'Light'],
        [25, 'Strong'],
      ]),
    (!!controller || usesFingers()) &&
      segments(host, 'gameVibration', 'Vibrate for the game', [
        [false, 'Off'],
        [true, 'On'],
      ]),
    h(
      controller ? 'div.jasm-keys.jasm-has-controller' : 'div.jasm-keys',
      null,
      PHONE_KEYS.map((key) => [
        h('span', null, ACTION_LABELS[key]),
        keyboardButton(key),
        controller && controllerButton(key),
      ]),
      controller &&
        extraActions.map((extra) => [h('span', null, ACTION_LABELS[extra]), h('span'), controllerButton(extra)]),
    ),
    hint(
      controller
        ? 'Choose a key to change it.'
        : 'Choose a key to change it. To use a controller, press a button on it.',
    ),
    action(
      'Reset the keys',
      () => host.chooseSettings({ keyboard: DEFAULT_KEYBOARD, controller: DEFAULT_CONTROLLER }),
      'reset',
    ),
  ];
}
