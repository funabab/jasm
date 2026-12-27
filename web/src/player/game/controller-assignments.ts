import { isPhoneKey } from '../../emulator/player/keys.ts';
import type { ControllerAction, PhoneKey } from '../../emulator/player/keys.ts';
import { controllerId, hasStandardLayout, inputLabel, setButtonHint } from '../../shared/button-marks.ts';
import { $, $$ } from '../../shared/dom.ts';
import { oneOf } from '../../shared/guards.ts';
import { settings } from '../settings.ts';
import { arrowRing, digitKeys, sill, toolbar } from './game-elements.ts';

export type Assignment = ControllerAction | 'arrows' | 'digits' | 'own' | 'none';

const DIRECTION_GROUPS = {
  d: ['b12', 'b13', 'b14', 'b15'],
  l: ['l-up', 'l-down', 'l-left', 'l-right'],
  r: ['r-up', 'r-down', 'r-left', 'r-right'],
};
const GROUP_NAMES: Record<string, string> = { d: 'D-pad', l: 'Left stick', r: 'Right stick' };
const isGroup = oneOf('d', 'l', 'r');
export const inputsOfGroup = (input: string): string[] | undefined =>
  isGroup(input) ? DIRECTION_GROUPS[input] : undefined;

export const GROUP_KEYS: Record<'arrows' | 'digits', PhoneKey[]> = {
  arrows: ['up', 'down', 'left', 'right'],
  digits: ['2', '8', '4', '6'],
};
const CORNER_OF_DIGIT: Partial<Record<ControllerAction, string>> = {
  1: 'up-left',
  3: 'up-right',
  7: 'down-left',
  9: 'down-right',
};
const digitInCorner = (corner: string) =>
  Object.keys(CORNER_OF_DIGIT)
    .filter(isPhoneKey)
    .find((digit) => CORNER_OF_DIGIT[digit] === corner);

const ASSIGNMENT_NAMES: Partial<Record<Assignment, string>> = {
  fire: 'OK',
  softl: 'Left soft key',
  softr: 'Right soft key',
  star: '*',
  hash: '#',
  up: 'Up',
  down: 'Down',
  left: 'Left',
  right: 'Right',
  pause: 'Pause',
  keep: 'Save moment',
  arrows: 'Arrows',
  digits: 'Digits',
  own: 'Mixed',
  none: 'Nothing',
};
export const assignmentName = (assignment: Assignment): string => ASSIGNMENT_NAMES[assignment] ?? assignment;
export const inputName = (input: string): string => GROUP_NAMES[input] ?? inputLabel(input);

const FACE_AND_SHOULDER_BUTTONS = ['b0', 'b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7', 'b8', 'b9'];
const HINT_ORDER = [
  ...FACE_AND_SHOULDER_BUTTONS,
  'b11',
  'b10',
  'b16',
  'b17',
  ...DIRECTION_GROUPS.r,
  ...DIRECTION_GROUPS.l,
  ...DIRECTION_GROUPS.d,
];

const movedAxes = new Set<string>();
export const isUnusualAxis = (input: string): boolean => movedAxes.has(input);
export function noteUnusualAxis(input: string): void {
  if (input.startsWith('a') && !hasStandardLayout()) movedAxes.add(input);
}

export function assignableInputs(): string[] {
  if (hasStandardLayout()) {
    const touchpad = inputLabel('b17').startsWith('Touch') ? ['b17'] : [];
    return [...FACE_AND_SHOULDER_BUTTONS, 'd', 'l', 'r', 'b11', 'b10', ...touchpad];
  }
  const gamepad = navigator.getGamepads().find((other) => other?.id === controllerId());
  const buttons = (gamepad?.buttons ?? []).map((_, i) => 'b' + i);
  const assignedAxes = Object.keys(settings.pad).filter((input) => /^a\d/.test(input));
  return ['l', ...buttons, ...new Set([...assignedAxes, ...movedAxes])];
}

export function assignmentOf(input: string): Assignment {
  const group = inputsOfGroup(input);
  if (!group) return settings.pad[input] ?? 'none';
  const actions = group.map((part) => settings.pad[part]);
  for (const name of ['arrows', 'digits'] as const)
    if (GROUP_KEYS[name].every((key, i) => key === actions[i])) return name;
  return actions.some(Boolean) ? 'own' : 'none';
}

function inputsFor(action: ControllerAction): string[] {
  const inputs = [...HINT_ORDER, ...Object.keys(settings.pad).filter((input) => !HINT_ORDER.includes(input))];
  const assigned = inputs.filter(
    (input) => settings.pad[input] === action && (hasStandardLayout() || !input.startsWith('r')),
  );
  const corner = CORNER_OF_DIGIT[action];
  if (!corner || !hasStandardLayout()) return assigned;
  const sticks = ['r', 'l'].filter((stick) => assignmentOf(stick) === 'digits');
  return [...assigned, ...sticks.map((stick) => `${stick}-${corner}`)];
}

export function updateButtonHints(): void {
  for (const button of [...$$('[data-key]', digitKeys), $('.ok', arrowRing)]) {
    const { key } = button.dataset;
    if (isPhoneKey(key)) setButtonHint($('.pms', button), inputsFor(key)[0] ?? '');
  }
  for (const button of $$('.soft', sill)) {
    const { key } = button.dataset;
    if (!isPhoneKey(key)) continue;
    const buttons = inputsFor(key).filter((input) => input.startsWith('b'));
    setButtonHint($('.pms', button), buttons.slice(0, 2).join(' '));
  }
  setButtonHint($('.tools > .pms', toolbar), inputsFor('pause')[0] ?? '');
}

export function phoneKeysFor(heldInputs: Iterable<string>): Set<PhoneKey> {
  const inputs = new Set(heldInputs);
  const keys = new Set<PhoneKey>();
  for (const group of Object.values(DIRECTION_GROUPS)) {
    const held = group.filter((input) => inputs.has(input));
    const arrows = held.map(
      (input) => GROUP_KEYS.arrows[GROUP_KEYS.digits.findIndex((key) => key === settings.pad[input])],
    );
    const digit = digitInCorner(arrows.join('-'));
    if (!digit) continue;
    keys.add(digit);
    for (const input of held) inputs.delete(input);
  }
  for (const input of inputs) {
    const action = settings.pad[input];
    if (isPhoneKey(action)) keys.add(action);
  }
  if (settings.diagonals !== 'numbers') return keys;
  const arrows = GROUP_KEYS.arrows.filter((arrow) => keys.has(arrow));
  const digit = digitInCorner(arrows.join('-'));
  if (!digit) return keys;
  for (const arrow of arrows) keys.delete(arrow);
  return keys.add(digit);
}
