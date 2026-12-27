// Settings: defaults, then what was changed for all games, then what was changed for this one.
import * as store from '../../js/store.js';
import { KEYBOARD, PAD } from '../../js/keys.js';
import { FIRST, named } from '../../js/looks.js';
import { isRecord } from '../../js/stored.js';

export const DEFAULTS = {
  look: FIRST,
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
  keyboard: KEYBOARD,
  pad: PAD,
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
let shared = {};
let own = {};
let id = null;
export const cfg = { ...DEFAULTS };
/** What older versions stored: on or off, where there is a choice now; a network that is no more. */
const OLD = { look: { detail: FIRST }, tick: { true: 12, false: 0 }, keypad: { true: 'all', false: 'none' } };
export const alone = () => !!own.alone;
/** Whether this game has a taste of its own that keepAlone(false) would forget. */
export const differs = () => Object.keys(own).some((k) => k !== 'alone' && !OWN.has(k));

const record = (v) => (isRecord(v) ? v : {});
const size = (v) => v === 'auto' || /^\d{2,3}x\d{2,3}$/.test(v);
const one =
  (...all) =>
  (v) =>
    all.includes(v);
const from = (a, b) => (v) => v >= a && v <= b;
/** What a setting may be besides being of the kind of its default. One that is not counts as not set. */
const MAY = {
  look: (v) => !!named(v),
  fit: one('fill', 'whole', 'half'),
  diagonals: one('arrows', 'numbers', 'off'),
  keypad: one('all', 'few', 'none'),
  screen: size,
  turn: one('auto', 'none', 'cw', 'ccw'),
  volume: from(0, 1),
  tick: from(0, 100),
  dead: from(0, 0.95),
  maker: from(0, 9),
  frameMs: from(0, 1000),
  speed: from(0.1, 8),
  midlet: from(0, 999),
};
const good = (k, v) => {
  v = OLD[k]?.[v] ?? v;
  return typeof v === typeof DEFAULTS[k] && (typeof v !== 'object' || isRecord(v)) && (MAY[k]?.(v) ?? true)
    ? v
    : undefined;
};
const blend = () => {
  for (const k in DEFAULTS) cfg[k] = good(k, own[k]) ?? good(k, shared[k]) ?? DEFAULTS[k];
};
export async function start() {
  shared = record(await store.get('kv', 'settings').catch(() => null));
  blend();
}
export async function choose(game) {
  id = game;
  const had = id && (await store.get('kv', 'settings/' + id).catch(() => null));
  if (id === game) {
    own = record(had);
    blend();
  } // else another game was chosen while these were on their way
}
/** Another file of the same game begins with the taste this one has of its own, unless it has settings already. */
export async function follow(from, to) {
  const had = await store.get('kv', 'settings/' + from);
  if (had?.alone && !(await store.get('kv', 'settings/' + to)))
    await store.put('kv', 'settings/' + to, Object.fromEntries(Object.entries(had).filter(([k]) => !OWN.has(k))));
}
/** Where the browser keeps nothing a choice still holds until the page goes. */
const keep = (mine) => {
  store.put('kv', mine ? 'settings/' + id : 'settings', mine ? own : shared).catch(() => {});
};
export function set(key, value) {
  const mine = id && (OWN.has(key) || own.alone);
  (mine ? own : shared)[key] = value;
  if (!mine) delete own[key];
  blend();
  keep(mine);
}
/** Whether changes to picture, sound and controls stay with this game. */
export function keepAlone(on) {
  if (on) own.alone = true;
  else own = Object.fromEntries(Object.entries(own).filter(([k]) => OWN.has(k)));
  blend();
  keep(true);
}
