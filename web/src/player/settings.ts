import { DEFAULT_UPSCALER, findUpscaler } from '../emulator/picture/upscaler-options.ts';
import type { UpscalerId } from '../emulator/picture/upscaler-options.ts';
import { DEFAULT_CONTROLLER, DEFAULT_KEYBOARD, isControllerAction, isPhoneKey } from '../emulator/player/keys.ts';
import type { ControllerAction, PhoneKey } from '../emulator/player/keys.ts';
import * as store from '../emulator/storage/database.ts';
import { isBoolean, isNumber, isRecord, isString, oneOf } from '../shared/guards.ts';
import type { Guard } from '../shared/guards.ts';

export interface Settings {
  look: UpscalerId;
  fit: 'fill' | 'whole' | 'half';
  volume: number;
  rumble: boolean;
  tick: number;
  dead: number;
  diagonals: 'arrows' | 'numbers' | 'off';
  keypad: 'all' | 'few' | 'none';
  stats: boolean;
  background: boolean;
  swift: boolean;
  keyboard: Record<string, PhoneKey>;
  pad: Record<string, ControllerAction>;
  screen: string;
  maker: number;
  frameMs: number;
  speed: number;
  midlet: number;
  turn: 'auto' | 'none' | 'cw' | 'ccw';
  bend: boolean;
}
export type Setting = keyof Settings;
type StoredSettings = Record<string, unknown>;

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  look: DEFAULT_UPSCALER,
  fit: 'fill',
  volume: 0.8,
  rumble: true,
  tick: 12,
  dead: 0.35,
  diagonals: 'arrows',
  keypad: 'all',
  stats: false,
  background: false,
  swift: false,
  keyboard: DEFAULT_KEYBOARD,
  pad: DEFAULT_CONTROLLER,
  screen: 'auto',
  maker: 0,
  frameMs: 0,
  speed: 1,
  midlet: 0,
  turn: 'auto',
  bend: true,
};
const ALWAYS_PER_GAME = new Set(['screen', 'maker', 'frameMs', 'speed', 'midlet', 'turn', 'bend']);
const VALUES_OF_OLDER_VERSIONS: Partial<Record<Setting, Record<string, unknown>>> = {
  look: { detail: DEFAULT_UPSCALER },
  tick: { true: 12, false: 0 },
  keypad: { true: 'all', false: 'none' },
};

const numberFrom =
  (min: number, max: number): Guard<number> =>
  (v): v is number =>
    isNumber(v) && v >= min && v <= max;

const assignmentsTo =
  <T>(isAction: Guard<T>): Guard<Record<string, T>> =>
  (v): v is Record<string, T> => {
    if (!isRecord(v)) return false;
    for (const [button, action] of Object.entries(v)) if (!isAction(action)) delete v[button];
    return true;
  };

const VALID_VALUES: { [K in Setting]: Guard<Settings[K]> } = {
  look: (v): v is UpscalerId => !!findUpscaler(v),
  fit: oneOf('fill', 'whole', 'half'),
  diagonals: oneOf('arrows', 'numbers', 'off'),
  keypad: oneOf('all', 'few', 'none'),
  screen: (v): v is string => isString(v) && /^(auto|\d{2,3}x\d{2,3})$/.test(v),
  turn: oneOf('auto', 'none', 'cw', 'ccw'),
  volume: numberFrom(0, 1),
  tick: numberFrom(0, 100),
  dead: numberFrom(0, 0.95),
  maker: numberFrom(0, 9),
  frameMs: numberFrom(0, 1000),
  speed: numberFrom(0.1, 8),
  midlet: numberFrom(0, 999),
  rumble: isBoolean,
  stats: isBoolean,
  background: isBoolean,
  swift: isBoolean,
  bend: isBoolean,
  keyboard: assignmentsTo(isPhoneKey),
  pad: assignmentsTo(isControllerAction),
};

export const settings: Settings = { ...DEFAULT_SETTINGS };
let sharedSettings: StoredSettings = {};
let gameSettings: StoredSettings = {};
let gameId: string | null = null;

export const gameHasOwnSettings = (): boolean => !!gameSettings.alone;
export const hasOwnPreferences = (): boolean =>
  Object.keys(gameSettings).some((name) => name !== 'alone' && !ALWAYS_PER_GAME.has(name));

const isSetting = (name: string): name is Setting => name in DEFAULT_SETTINGS;

function validValue<K extends Setting>(name: K, stored: unknown): Settings[K] | undefined {
  const value = VALUES_OF_OLDER_VERSIONS[name]?.[String(stored)] ?? stored;
  return VALID_VALUES[name](value) ? value : undefined;
}

function updateSetting<K extends Setting>(name: K) {
  settings[name] =
    validValue(name, gameSettings[name]) ?? validValue(name, sharedSettings[name]) ?? DEFAULT_SETTINGS[name];
}

function updateSettings() {
  for (const name of Object.keys(DEFAULT_SETTINGS)) if (isSetting(name)) updateSetting(name);
}

const readStored = (key: string) => store.get('kv', key, isRecord);

export async function loadSettings(): Promise<void> {
  sharedSettings = (await readStored('settings').catch(() => null)) ?? {};
  updateSettings();
}

export async function loadGameSettings(id: string | null): Promise<void> {
  gameId = id;
  const stored = id ? await readStored('settings/' + id).catch(() => null) : null;
  const isStillChosen = gameId === id;
  if (!isStillChosen) return;
  gameSettings = stored ?? {};
  updateSettings();
}

export async function copyGameSettings(fromId: string, toId: string): Promise<void> {
  const stored = await readStored('settings/' + fromId);
  if (!stored?.alone || (await store.getUnchecked('kv', 'settings/' + toId))) return;
  const preferences = Object.entries(stored).filter(([name]) => !ALWAYS_PER_GAME.has(name));
  await store.put('kv', 'settings/' + toId, Object.fromEntries(preferences));
}

function save(forThisGame: boolean) {
  const [key, value] = forThisGame ? ['settings/' + gameId, gameSettings] : ['settings', sharedSettings];
  store.put('kv', key, value).catch(() => {});
}

export function changeSetting<K extends Setting>(name: K, value: Settings[K]): void {
  const forThisGame = !!gameId && (ALWAYS_PER_GAME.has(name) || gameHasOwnSettings());
  if (forThisGame) gameSettings[name] = value;
  else {
    sharedSettings[name] = value;
    delete gameSettings[name];
  }
  updateSettings();
  save(forThisGame);
}

export function setGameHasOwnSettings(on: boolean): void {
  if (on) gameSettings.alone = true;
  else gameSettings = Object.fromEntries(Object.entries(gameSettings).filter(([name]) => ALWAYS_PER_GAME.has(name)));
  updateSettings();
  save(true);
}
