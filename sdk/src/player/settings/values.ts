import { DEFAULT_UPSCALER, findUpscaler } from '../../../../web/src/emulator/picture/upscaler-options.ts';
import {
  DEFAULT_CONTROLLER,
  DEFAULT_KEYBOARD,
  isControllerAction,
  isPhoneKey,
} from '../../../../web/src/emulator/player/keys.ts';
import { isBoolean, isNumber, isRecord, isString, mapOf, oneOf } from '../../../../web/src/shared/guards.ts';
import type { Guard } from '../../../../web/src/shared/guards.ts';
import { JasmError } from '../jasm-error.ts';
import type { PlayerSettings, ScreenSize, Upscaler } from '../../types.ts';

export type Setting = keyof PlayerSettings;

export const DEFAULT_SETTINGS: Readonly<PlayerSettings> = {
  upscaler: DEFAULT_UPSCALER,
  size: 'fill',
  turn: 'none',
  volume: 0.8,
  muted: false,
  keypad: 'auto',
  diagonals: 'arrows',
  keyVibration: 12,
  gameVibration: true,
  stickDeadZone: 0.35,
  keyboard: DEFAULT_KEYBOARD,
  controller: DEFAULT_CONTROLLER,
  screen: 'auto',
  phone: 'auto',
  speed: 1,
  frameRate: 0,
  program: 0,
  fullProcessor: false,
  runHidden: false,
};

export const SETTINGS_OF_ONE_GAME: ReadonlySet<Setting> = new Set<Setting>([
  'turn',
  'screen',
  'phone',
  'speed',
  'frameRate',
  'program',
]);
export const NEEDS_RESTART: ReadonlySet<Setting> = new Set<Setting>(['screen', 'phone', 'program']);

const numberFrom =
  (min: number, max: number): Guard<number> =>
  (v): v is number =>
    isNumber(v) && v >= min && v <= max;

const isScreen = (v: unknown): v is 'auto' | ScreenSize => isString(v) && /^(auto|\d{2,3}x\d{2,3})$/.test(v);

const VALID_VALUES: { [K in Setting]: Guard<PlayerSettings[K]> } = {
  upscaler: (v): v is Upscaler => !!findUpscaler(v),
  size: oneOf('fill', 'whole', 'small'),
  turn: oneOf('none', 'left', 'right'),
  volume: numberFrom(0, 1),
  muted: isBoolean,
  keypad: oneOf('auto', 'on', 'off'),
  diagonals: oneOf('arrows', 'numbers', 'off'),
  keyVibration: numberFrom(0, 100),
  gameVibration: isBoolean,
  stickDeadZone: numberFrom(0, 0.95),
  keyboard: mapOf(isPhoneKey),
  controller: mapOf(isControllerAction),
  screen: isScreen,
  phone: oneOf('auto', 'nokia', 'siemens', 'motorola', 'old-motorola'),
  speed: numberFrom(0.1, 8),
  frameRate: numberFrom(0, 120),
  program: numberFrom(0, 999),
  fullProcessor: isBoolean,
  runHidden: isBoolean,
};

export const isSetting = (name: string): name is Setting => Object.hasOwn(DEFAULT_SETTINGS, name);

function keepIfValid<K extends Setting>(valid: Partial<PlayerSettings>, name: K, value: unknown) {
  if (VALID_VALUES[name](value)) valid[name] = value;
}

export function validSettings(values: unknown): Partial<PlayerSettings> {
  const valid: Partial<PlayerSettings> = {};
  if (!isRecord(values)) return valid;
  for (const [name, value] of Object.entries(values)) if (isSetting(name)) keepIfValid(valid, name, value);
  return valid;
}

export function invalidNames(values: object): string[] {
  const valid = validSettings(values);
  return Object.entries(values)
    .filter(([name, value]) => value !== undefined && !Object.hasOwn(valid, name))
    .map(([name]) => name);
}

const sayInvalid = (names: string[]) => `These settings have a value it does not know: ${names.join(', ')}`;

export function warnAboutInvalid(values: object = {}): void {
  const names = invalidNames(values);
  if (names.length) console.warn(`jasm-player: ${sayInvalid(names)}`);
}

export function refuseInvalid(values: object): void {
  const names = invalidNames(values);
  if (names.length) throw new JasmError('wrong-use', sayInvalid(names));
}

const isSame = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

export const changedSettings = (before: PlayerSettings, after: PlayerSettings): Setting[] =>
  Object.keys(DEFAULT_SETTINGS)
    .filter(isSetting)
    .filter((name) => !isSame(before[name], after[name]));

export const pickSettings = (values: Partial<PlayerSettings>, ofOneGame: boolean): Partial<PlayerSettings> =>
  Object.fromEntries(
    Object.entries(values).filter(([name]) => isSetting(name) && SETTINGS_OF_ONE_GAME.has(name) === ofOneGame),
  );
