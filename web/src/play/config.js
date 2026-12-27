// Settings: defaults, then what was changed for all games, then what was changed for this one.
import * as store from '../../js/store.js';
import { KEYBOARD, PAD } from '../../js/keys.js';
import { FIRST } from '../../js/looks.js';

export const DEFAULTS = {
  look: FIRST, fit: 'fill',
  volume: 0.8, rumble: true, tick: 12, dead: 0.35, diagonals: 'arrows', keypad: 'all', stats: false, background: false, swift: false,
  keyboard: KEYBOARD, pad: PAD,
  screen: 'auto', maker: 0, frameMs: 0, speed: 1, midlet: 0, turn: 'auto', bend: true,
};
/** These describe the game, not the player's taste, so they never apply to other games. */
const OWN = new Set(['screen', 'maker', 'frameMs', 'speed', 'midlet', 'turn', 'bend']);
let shared = {}, own = {}, id = null;
export const cfg = { ...DEFAULTS };
/** What older versions stored: on or off, where there is a choice now; a network that is no more. */
const OLD = { look: { detail: FIRST }, tick: { true: 12, false: 0 }, keypad: { true: 'all', false: 'none' } };
export const alone = () => !!own.alone;
/** Whether this game has a taste of its own that keepAlone(false) would forget. */
export const differs = () => Object.keys(own).some((k) => k !== 'alone' && !OWN.has(k));

const blend = () => { for (const k in DEFAULTS) { const v = own[k] ?? shared[k] ?? DEFAULTS[k]; cfg[k] = OLD[k]?.[v] ?? v; } };
export async function start() { shared = await store.get('kv', 'settings') ?? {}; blend(); }
export async function choose(game) { id = game; own = (id && await store.get('kv', 'settings/' + id)) || {}; blend(); }
/** Another file of the same game begins with the taste this one has of its own, unless it has settings already. */
export async function follow(from, to) {
  const had = await store.get('kv', 'settings/' + from);
  if (had?.alone && !await store.get('kv', 'settings/' + to)) await store.put('kv', 'settings/' + to, Object.fromEntries(Object.entries(had).filter(([k]) => !OWN.has(k))));
}
export function set(key, value) {
  const mine = id && (OWN.has(key) || own.alone);
  (mine ? own : shared)[key] = value;
  if (!mine) delete own[key];
  blend();
  store.put('kv', mine ? 'settings/' + id : 'settings', mine ? own : shared);
}
/** Whether changes to picture, sound and controls stay with this game. */
export function keepAlone(on) { if (on) own.alone = true; else own = Object.fromEntries(Object.entries(own).filter(([k]) => OWN.has(k))); blend(); store.put('kv', 'settings/' + id, own); }
