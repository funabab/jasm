// Settings: defaults, then what was changed for all games, then what was changed for this one.
import * as store from '../emulator/storage/database.ts';
import { DEFAULT_KEYBOARD, DEFAULT_CONTROLLER, isControllerAction, isPhoneKey } from '../emulator/player/keys.ts';
import type { ControllerAction, PhoneKey } from '../emulator/player/keys.ts';
import { DEFAULT_UPSCALER, findUpscaler } from '../emulator/picture/upscaler-options.ts';
import type { UpscalerId } from '../emulator/picture/upscaler-options.ts';
import { isBoolean, isNumber, isRecord, isString, oneOf } from '../shared/guards.ts';
import type { Guard } from '../shared/guards.ts';

export interface Settings {
  look: UpscalerId;
  fit: 'fill' | 'whole' | 'half';
  volume: number;
  rumble: boolean;
  /** How long a key of the page shakes the phone, in milliseconds. */
  tick: number;
  /** How far a stick has to go before it counts, 0 to 1. */
  dead: number;
  diagonals: 'arrows' | 'numbers' | 'off';
  keypad: 'all' | 'few' | 'none';
  stats: boolean;
  background: boolean;
  swift: boolean;
  /** What a key of the keyboard, or a button of the controller, does. */
  keyboard: Record<string, PhoneKey>;
  pad: Record<string, ControllerAction>;
  /** `auto`, or a size as `240x320`. */
  screen: string;
  maker: number;
  frameMs: number;
  speed: number;
  midlet: number;
  turn: 'auto' | 'none' | 'cw' | 'ccw';
  bend: boolean;
}
export type Setting = keyof Settings;
export const DEFAULTS: Readonly<Settings> = {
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
/** These describe the game, not the player's taste, so they never apply to other games. */
const OWN = new Set(['screen', 'maker', 'frameMs', 'speed', 'midlet', 'turn', 'bend']);
/** What was changed, as it was kept: any of it may be damaged or years old. `alone`: this game has a taste of its own. */
type Changed = Record<string, unknown>;
let shared: Changed = {};
let own: Changed = {};
let id: string | null = null;
export const cfg: Settings = { ...DEFAULTS };
/** What older versions stored: on or off, where there is a choice now; a network that is no more. */
const OLD: Partial<Record<Setting, Record<string, unknown>>> = {
  look: { detail: DEFAULT_UPSCALER },
  tick: { true: 12, false: 0 },
  keypad: { true: 'all', false: 'none' },
};
export const alone = (): boolean => !!own.alone;
/** Whether this game has a taste of its own that keepAlone(false) would forget. */
export const differs = (): boolean => Object.keys(own).some((k) => k !== 'alone' && !OWN.has(k));

const from =
  (a: number, b: number): Guard<number> =>
  (v): v is number =>
    isNumber(v) && v >= a && v <= b;
/** A record of what keys do. A key that does something nobody knows any more does nothing. */
const jobs =
  <T>(is: Guard<T>): Guard<Record<string, T>> =>
  (v): v is Record<string, T> => {
    if (!isRecord(v)) return false;
    for (const [k, x] of Object.entries(v)) if (!is(x)) delete v[k];
    return true;
  };
/** What a setting may be. One that is not counts as not set. */
const MAY: { [K in Setting]: Guard<Settings[K]> } = {
  look: (v): v is UpscalerId => !!findUpscaler(v),
  fit: oneOf('fill', 'whole', 'half'),
  diagonals: oneOf('arrows', 'numbers', 'off'),
  keypad: oneOf('all', 'few', 'none'),
  screen: (v): v is string => isString(v) && /^(auto|\d{2,3}x\d{2,3})$/.test(v),
  turn: oneOf('auto', 'none', 'cw', 'ccw'),
  volume: from(0, 1),
  tick: from(0, 100),
  dead: from(0, 0.95),
  maker: from(0, 9),
  frameMs: from(0, 1000),
  speed: from(0.1, 8),
  midlet: from(0, 999),
  rumble: isBoolean,
  stats: isBoolean,
  background: isBoolean,
  swift: isBoolean,
  bend: isBoolean,
  keyboard: jobs(isPhoneKey),
  pad: jobs(isControllerAction),
};
const isSetting = (k: string): k is Setting => k in DEFAULTS;
function good<K extends Setting>(k: K, v: unknown): Settings[K] | undefined {
  const now = OLD[k]?.[String(v)] ?? v;
  return MAY[k](now) ? now : undefined;
}
function settle<K extends Setting>(k: K) {
  cfg[k] = good(k, own[k]) ?? good(k, shared[k]) ?? DEFAULTS[k];
}
const blend = () => {
  for (const k of Object.keys(DEFAULTS)) if (isSetting(k)) settle(k);
};
const changed = (key: string) => store.get('kv', key, isRecord);
export async function start(): Promise<void> {
  shared = (await changed('settings').catch(() => null)) ?? {};
  blend();
}
export async function choose(game: string | null): Promise<void> {
  id = game;
  const had = game ? await changed('settings/' + game).catch(() => null) : null;
  if (id === game) {
    own = had ?? {};
    blend();
  } // else another game was chosen while these were on their way
}
/** Another file of the same game begins with the taste this one has of its own, unless it has settings already. */
export async function follow(old: string, to: string): Promise<void> {
  const had = await changed('settings/' + old);
  if (had?.alone && !(await store.getUnchecked('kv', 'settings/' + to)))
    await store.put('kv', 'settings/' + to, Object.fromEntries(Object.entries(had).filter(([k]) => !OWN.has(k))));
}
/** Where the browser keeps nothing a choice still holds until the page goes. */
const keep = (mine: boolean) => {
  store.put('kv', mine ? 'settings/' + id : 'settings', mine ? own : shared).catch(() => {});
};
export function set<K extends Setting>(key: K, value: Settings[K]): void {
  const mine = !!id && (OWN.has(key) || alone());
  (mine ? own : shared)[key] = value;
  if (!mine) delete own[key];
  blend();
  keep(mine);
}
/** Whether changes to picture, sound and controls stay with this game. */
export function keepAlone(on: boolean): void {
  if (on) own.alone = true;
  else own = Object.fromEntries(Object.entries(own).filter(([k]) => OWN.has(k)));
  blend();
  keep(true);
}
