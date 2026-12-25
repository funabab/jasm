// The player: one game, its keys and its settings.
import * as store from '../js/store.js';
import * as sources from '../js/sources/index.js';
import * as keep from '../js/keep.js';
import { load, probe } from '../js/core.js';
import { Player, picture, volume } from '../js/player.js';
import { Screens } from '../js/screens.js';
import { KEYS, LABEL, codeName } from '../js/keys.js';
import { inputName } from '../js/pads.js';
import * as conf from './config.js';
import { h, $, kb, reicon } from './dom.js';

const { cfg } = conf;
export let player = null, game = null;
let started = 0, played = 0, jar = null, attrs = '', suite = [], tab = 'Picture', waiting = null, idle, size = '240x320', pads, said;
const SIZES = ['128x128', '128x160', '176x208', '176x220', '240x320', '320x240', '240x400', '360x640'];
const shrink = async (stream) => new Response(stream).blob();
const zip = (b) => shrink(new Blob([b]).stream().pipeThrough(new CompressionStream('gzip')));
const unzip = async (b) => new Uint8Array(await new Response(b.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
let build;
const buildId = () => build ??= fetch('../bin/jasm.wasm').then((r) => r.arrayBuffer()).then((b) => crypto.subtle.digest('SHA-1', b)).then((d) => [...new Uint8Array(d, 0, 6)].map((x) => x.toString(16).padStart(2, '0')).join(''));

export function setup(p, leave) {
  pads = p;
  $('back').onclick = leave;
  $('tune').onclick = () => panel($('panel').hidden);
  $('full').onclick = full;
  $('keep').onclick = keepState;
  $('hush').onclick = () => { if (!player || player.over) return; if (!$('panel').hidden) panel(false); else player.pause(!player.paused); };
  $('keys').onclick = () => change('keypad', cfg.keypad === 'all' ? 'few' : 'all');
  $('loud').onclick = () => { conf.set('volume', cfg.volume ? 0 : 0.8); apply('volume'); if (!$('panel').hidden) fill(); };
  for (const [id, key] of [['softl', 'softl'], ['softr', 'softr']]) hold($(id), key);
  const LETTERS = { 2: 'abc', 3: 'def', 4: 'ghi', 5: 'jkl', 6: 'mno', 7: 'pqrs', 8: 'tuv', 9: 'wxyz' };
  const b = (n, bare) => (bare ? named : hold)(h('button.key', { 'aria-label': LABEL[n] }, { star: '*', hash: '#', fire: 'OK' }[n] ?? n, h('small', { className: 'k-' + n }, LETTERS[n] ?? '')), n);
  const way = (n) => { const e = h('button.way.' + n, { 'aria-label': LABEL[n], tabIndex: -1 }); e.dataset.key = n; return e; };
  const ok = b('fire'); ok.classList.add('ok'); ok.lastChild.remove();
  const soft = (n) => hold(h('button.key', { 'aria-label': LABEL[n] }, h('span', { 'data-soft': n }), h('small', { className: 'k-' + n })), n);
  $('phone').append(h('div.head', null, soft('softl'), soft('softr')), h('div.ring.key', null, way('up'), way('down'), way('left'), way('right'), ok),
    h('div.pad', null, ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'star', '0', 'hash'].map((n) => { const e = b(n, true); return e; })));
  steer(document.querySelector('#phone .ring')); glide(document.querySelector('#phone .pad'));
  if (!document.fullscreenEnabled) $('full').remove();
  $('stage').addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') byPad(false); });
  $('stage').addEventListener('contextmenu', (e) => { if (touch.matches) e.preventDefault(); });
  touch.addEventListener('change', () => layout());
  $('stage').addEventListener('pointermove', stir);
  addEventListener('resize', () => layout());
  document.addEventListener('visibilitychange', () => { if (!document.hidden && player && !player.paused) wake(true); }); // the worker stops the game; the browser takes the wake lock
  addEventListener('pagehide', () => { player?.pause(true); remember(); });
}
const touch = matchMedia('(pointer: coarse)');
const named = (el, name) => { el.dataset.key = name; el.tabIndex = -1; return el; };
// A key answers under the finger, `cfg.tick` milliseconds long. A phone does one vibration at a time,
// so while the game's own runs there is no tick, which would cut it short.
let buzzing = 0;
const tick = () => { if (cfg.tick && touch.matches && performance.now() > buzzing) navigator.vibrate?.(cfg.tick); };
/** The ring: a thumb can roll from one direction to the next, and between two for a diagonal. */
function steer(ring) {
  const on = new Map(), ALL = ['right', 'down', 'left', 'up'];
  const point = (e) => {
    const r = ring.getBoundingClientRect(), x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2;
    if (Math.hypot(x, y) < r.width * 0.13) return []; // the middle, when a thumb crosses it
    const t = Math.atan2(y, x) / (Math.PI / 2), near = Math.round(t), off = t - near, dirs = [ALL[(near + 4) % 4]];
    if (cfg.diagonals !== 'off' && Math.abs(off) > 0.3) dirs.push(ALL[(near + Math.sign(off) + 4) % 4]);
    if (dirs.length < 2 || cfg.diagonals !== 'numbers') return dirs;
    return [{ 'up-left': '1', 'up-right': '3', 'down-left': '7', 'down-right': '9' }[`${dirs.find((d) => /up|down/.test(d))}-${dirs.find((d) => /left|right/.test(d))}`]];
  };
  const put = (id, dirs) => {
    const was = on.get(id) ?? [];
    for (const d of was) if (!dirs.includes(d)) player?.press(d, 'ring' + id, false);
    for (const d of dirs) if (!was.includes(d)) { player?.press(d, 'ring' + id, true); tick(); }
    dirs.length ? on.set(id, dirs) : on.delete(id);
  };
  ring.addEventListener('pointerdown', (e) => { if (e.target.closest('.ok')) return; e.preventDefault(); ring.setPointerCapture(e.pointerId); on.set(e.pointerId, []); put(e.pointerId, point(e)); on.has(e.pointerId) || on.set(e.pointerId, []); });
  ring.addEventListener('pointermove', (e) => { if (!on.has(e.pointerId)) return; const d = point(e); if (d.length) put(e.pointerId, d); });
  for (const t of ['pointerup', 'pointercancel']) ring.addEventListener(t, (e) => put(e.pointerId, []));
}
/** The digits: sliding onto the next key presses it. */
function glide(pad) {
  const on = new Map();
  const put = (id, key) => { const was = on.get(id); if (was === key) return; if (was) player?.press(was, 'glide' + id, false); if (key) { player?.press(key, 'glide' + id, true); tick(); } on.set(id, key); };
  const at = (e) => { const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('#phone .pad [data-key]'); return el?.dataset.key; };
  pad.addEventListener('pointerdown', (e) => { e.preventDefault(); pad.setPointerCapture(e.pointerId); put(e.pointerId, at(e)); });
  pad.addEventListener('pointermove', (e) => { if (on.has(e.pointerId)) { const k = at(e); if (k) put(e.pointerId, k); } });
  for (const t of ['pointerup', 'pointercancel']) pad.addEventListener(t, (e) => { put(e.pointerId, undefined); on.delete(e.pointerId); });
}
/** On a phone with a controller the drawn keys make way, until the glass is touched. */
let padded = false;
export function byPad(yes) { if (padded === yes || !touch.matches) return; padded = yes; layout(); }
/** Keeps the display from sleeping while a controller is all that moves. */
let awake;
async function wake(on) { try { if (on && !awake) { awake = await navigator.wakeLock?.request('screen'); awake?.addEventListener('release', () => { awake = null; }); } else if (!on) await awake?.release(); } catch { /* low battery */ } }
function hold(el, name) {
  named(el, name);
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.setPointerCapture(e.pointerId); player?.press(name, 'screen', true); tick(); });
  for (const t of ['pointerup', 'pointercancel']) el.addEventListener(t, () => player?.press(name, 'screen', false));
  return el;
}
export function say(text, ms = 2200) { $('said').textContent = text; $('said').classList.add('on'); clearTimeout(said); said = setTimeout(() => $('said').classList.remove('on'), ms); }
/** What the two soft keys do right now, on the phone and, when that is hidden, in the dock. */
function softs(l, r) { $('softl').textContent = l ?? ''; $('softr').textContent = r ?? ''; for (const e of document.querySelectorAll('[data-soft]')) e.textContent = (e.dataset.soft === 'softl' ? l : r) || ''; }
function stir() { $('stage').classList.remove('idle'); clearTimeout(idle); if (player && !player.paused) idle = setTimeout(() => $('stage').classList.add('idle'), 2600); }
export function full() { document.fullscreenElement ? document.exitFullscreen() : $('stage').requestFullscreen({ navigationUI: 'hide' }).catch(() => {}); }

function card(...kids) { $('holder').replaceChildren(h('div.card.slab', null, ...kids)); }

export async function start(g) {
  await stop();
  game = g; $('title').textContent = g.title; document.title = `${g.title} | Bloody Jasm`;
  $('stage').hidden = false; $('shelf').inert = true; document.body.style.overflow = 'hidden';
  $('stats').textContent = '';
  const [w, t] = (g.screen ?? '240x320').split('x').map(Number);
  $('holder').replaceChildren(h('div.wait', null, h('b', null, g.title), h('p', null, `Fetching ${g.size ? kb(g.size) : 'the game'} from ${g.source.name}`), h('progress')));
  layout({ width: w, height: t });
  await conf.choose(g.id);
  stir(); hints();
  try {
    jar = await keep.fetched(g, { played: true });
    attrs = await sources.attrs(g);
    if (game !== g) return;
    await load(fetch('../bin/jasm.wasm'));
    if (new Uint8Array(jar, 0, 2).join() !== '80,75') throw new Error('This is not a JAR file.');
    await run();
  } catch (e) {
    if (game !== g) return;
    card(h('h2', null, `${g.title} did not load`), h('p', null, e.message), h('button.key.red', { onclick: () => start(g) }, 'Try again'), h('button.key', { onclick: () => $('back').click() }, 'Back to the games'));
    $('holder').querySelector('button').focus();
  }
}
/** The programs in the JAR: one, but for a few collections. */
function programs() {
  const all = new Map();
  for (const [, n, what] of `${attrs}\n${probe(jar).manifest}`.matchAll(/^MIDlet-(\d+):[ \t]*(.+?)\s*$/gm)) if (!all.has(what.split(',').pop().trim())) all.set(what.split(',').pop().trim(), [+n, what]);
  return [...all.values()].sort((a, b) => a[0] - b[0]);
}
async function run(state) {
  await player?.close();
  suite = programs();
  const one = suite.find(([n]) => n === cfg.midlet);
  const auto = game.screen || probe(jar).screen || '240x320';
  size = cfg.screen === 'auto' ? auto : cfg.screen;
  const [width, height] = size.split('x').map(Number);
  player = new Player($('holder'), { jar, attrs: one ? `${attrs}\nMIDlet-1: ${one[1]}\n` : attrs, width, height, state, screens: true, background: cfg.background, swift: cfg.swift, save: await store.get('saves', game.id), maker: +cfg.maker, frameMs: cfg.frameMs, look: { look: cfg.look, strength: cfg.strength, tier: cfg.tier, light: touch.matches } });
  new Screens($('holder'), player);
  volume(cfg.volume); loud(); softs();
  $('stage').classList.remove('held'); reicon($('hush'), 'pause'); $('hush').dataset.tip = 'Pause';
  player.tune({ speed: cfg.speed });
  started = performance.now(); played = 0;
  const p = player;
  p.addEventListener('save', (e) => { store.put('saves', game.id, e.detail.data); store.settle(); });
  p.addEventListener('opened', () => layout());
  p.addEventListener('pause', (e) => { reicon($('hush'), e.detail.on ? 'play' : 'pause'); $('hush').dataset.tip = e.detail.on ? 'Resume' : 'Pause'; $('stage').classList.toggle('held', e.detail.on); wake(!e.detail.on); stir(); });
  p.addEventListener('press', ({ detail: { name, down } }) => { for (const b of document.querySelectorAll(`#stage [data-key="${name}"]`)) b.classList.toggle('on', down); });
  p.addEventListener('buzz', (e) => { if (cfg.rumble) { pads.rumble(e.detail.ms); if (touch.matches && navigator.vibrate?.(e.detail.ms)) buzzing = performance.now() + e.detail.ms; } });
  p.addEventListener('ready', (e) => { if (e.detail.graphics !== 'webgpu' && cfg.look === 'detail') say('No WebGPU in this browser, so the detail upscaler is off.', 5000); });
  p.addEventListener('state', (e) => {
    const s = e.detail;
    softs(s.left, s.right);
    if (s.fault || s.ended) over(s);
  });
  p.addEventListener('stats', (e) => { const s = e.detail; $('stats').textContent = cfg.stats ? `${Math.round(s.fps)} fps, ${Math.round(s.load * 100)}% busy${s.cost ? `, upscaler ${s.using} ${s.cost.toFixed(1)} ms` : ''}` : ''; });
  p.addEventListener('url', (e) => { if (/^https?:/.test(e.detail.url)) say(`The game wanted to open ${e.detail.url}`, 5000); });
  layout(); stir(); wake(true);
  if (!$('panel').hidden) fill();
}
async function over(s) {
  const p = player; if (!p || p.over) return;
  p.over = true; await remember();
  const log = s.fault ? await p.ask('log') : '';
  if (p !== player) return;
  await p.close(); player = null;
  card(h('h2', null, s.fault ? `${game.title} stopped` : 'The game has ended'),
    s.fault && h('p', null, s.fault + (/uncaught.*/.exec(log)?.[0] ? `. ${/uncaught.*/.exec(log)[0].slice(0, 240)}` : '')),
    h('button.key.red', { onclick: () => run() }, 'Start again'), h('button.key', { onclick: () => $('back').click() }, 'Back to the games'));
  $('holder').querySelector('button').focus();
}
export async function stop() {
  clearTimeout(idle);
  if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
  if (player) { await remember(); await player.close(); player = null; }
  wake(false); panel(false); game = null; jar = null;
  softs();
  $('holder').replaceChildren(); $('stage').hidden = true; $('shelf').inert = false; document.body.style.overflow = '';
  await conf.choose(null);
}
/** Notes the game for "Carry on", with a picture of where it was left. */
async function remember() {
  if (!player || !game) return;
  const g = game, secs = (performance.now() - started) / 1000 - played;
  played += secs;
  const was = await store.get('games', 'seen/' + g.id);
  let thumb = was?.thumb;
  const s = await Promise.race([player.ask('shot'), new Promise((ok) => setTimeout(ok, 500))]);
  if (s && new Set(new Uint32Array(s.px.buffer).filter((_, i) => i % 37 === 0)).size > 12) thumb = await new Promise((ok) => picture(s).toBlob(ok, 'image/webp', 0.9));
  const { id, title, maker, size: bytes, screen, cover, file, zip: z, slug, jad, attrs } = g, { handle, ...source } = g.source;
  await store.put('games', 'seen/' + g.id, { id, title, maker, size: bytes, screen, cover, file, zip: z, slug, source: handle ? { ...source, handle } : source, ...(g.handle && { handle: g.handle, paper: g.paper }), jad, attrs, last: Date.now(), secs: (was?.secs ?? 0) + secs, thumb });
}

const live = () => player;
/** Sizes the picture: as large as fits, or the largest whole number of screen pixels per game pixel. */
export function layout(of) {
  const player = of?.width ? of : live(); if (!player) return;
  const st = $('stage'), hand = touch.matches, tall = innerHeight > innerWidth, keys = cfg.keypad !== 'none' && !padded;
  st.classList.toggle('touch', hand); st.classList.toggle('tall', hand && tall); st.classList.toggle('flat', hand && !tall); st.classList.toggle('bare', !keys); st.classList.toggle('few', cfg.keypad === 'few');
  const side = hand || $('panel').hidden || innerWidth < 992 ? 0 : 432;
  // On a phone the keys and the dock have their own room, and the picture gets the rest.
  const css = getComputedStyle(st), edge = (n) => parseFloat(css.getPropertyValue('padding-' + n)) || 0;
  const over = hand && tall ? 44 + edge('top') : 0, under = hand && tall ? (keys ? $('phone').offsetHeight : edge('bottom')) : 0, beside = hand && !tall ? (keys ? Math.max(176, innerWidth * 0.21) + Math.max(edge('left'), edge('right')) : 60 + Math.max(edge('left'), edge('right'))) : 0;
  st.style.setProperty('--over', over + 'px'); st.style.setProperty('--under', under + 'px');
  const W = innerWidth - side - beside * 2, H = innerHeight - over - under;
  let k = Math.min(W / player.width, H / player.height);
  if (cfg.fit === 'whole') { const r = devicePixelRatio; k = Math.max(1, Math.floor(k * r)) / r; }
  if (cfg.fit === 'half') k *= 0.6;
  const w = player.width * k;
  st.style.setProperty('--w', w + 'px'); st.style.setProperty('--h', player.height * k + 'px'); st.style.setProperty('--half', w / 2 + 'px');
  const gutter = (W - w) / 2;
  st.classList.toggle('small', !keys || (!hand && gutter < 262));
  st.classList.toggle('tight', !hand && gutter < 92);
}

// Settings.

export function panel(on) {
  if (on === !$('panel').hidden) return;
  $('panel').hidden = !on; $('stage').classList.toggle('tuning', on); $('tune').setAttribute('aria-expanded', on);
  waiting = null;
  if (on) fill(); else if (game) hints();
  if (player && !player.over) player.pause(on);
  layout(); stir();
  if (on) $('panel').querySelector('[aria-selected=true]')?.focus(); else document.activeElement?.blur();
}
function loud() { reicon($('loud'), cfg.volume ? 'loud' : 'mute'); $('loud').dataset.tip = cfg.volume ? 'Mute' : 'Unmute'; }
const change = (k, v) => { conf.set(k, v); apply(k); fill(); };
function apply(k) {
  if (k === 'volume') loud();
  if (!player) return;
  if (['look', 'strength', 'tier'].includes(k)) player.look({ [k]: cfg[k] });
  if (k === 'frameMs' || k === 'speed' || k === 'background' || k === 'swift') player.tune({ [k]: cfg[k] });
  if (k === 'volume') { volume(cfg.volume); loud(); }
  if (k === 'fit' || k === 'keypad') layout();
  if (k === 'tick') tick();
  if (k === 'screen' || k === 'maker' || k === 'midlet') { run().then(() => player.pause(!$('panel').hidden)); }
  if (k === 'dead' || k === 'diagonals') tunePads();
}
export function tunePads() { pads.dead = cfg.dead; pads.diagonals = cfg.diagonals !== 'off'; }
const pick = (key, options, many) => h(many ? 'div.pick.many' : 'div.pick', { role: 'group' }, (Array.isArray(options) ? options : Object.entries(options)).map(([v, l]) => h('button', { 'aria-pressed': String(String(cfg[key]) === String(v)), onclick: () => change(key, typeof conf.DEFAULTS[key] === 'number' ? +v : v), 'data-f': key + v }, l)));
const set = (name, ...kids) => h('fieldset', null, h('legend', null, name), ...kids);
const slide = (key, name, min, max, step, show) => {
  const out = h('output', null, show(cfg[key]));
  return h('fieldset', null, h('div.name', null, name, out), h('input', { type: 'range', min, max, step, value: cfg[key], 'aria-label': name, 'data-f': key, oninput: (e) => { conf.set(key, +e.target.value); out.textContent = show(cfg[key]); apply(key); } }));
};
const toggle = (key, name) => h('button.toggle', { role: 'switch', 'aria-checked': String(cfg[key]), onclick: () => change(key, !cfg[key]), 'data-f': key }, name, h('i'));

const TABS = {
  Picture: () => [
    set('Upscaling', pick('look', { detail: 'Detail', crisp: 'Smooth', pixels: 'Pixels', lcd: 'LCD' }),
      h('p', null, { detail: 'A neural network redraws every frame at four times the size. It adds edges and texture, and gives back any speck of the original it would have lost.', crisp: 'Scales the picture without inventing anything. Pixel edges are softened by one screen pixel.', pixels: 'The exact pixels the game drew, as squares.', lcd: 'The stripes and grid of a phone screen, seen close up.' }[cfg.look])),
    cfg.look === 'detail' && slide('strength', 'Amount', 0, 1, 0.05, (v) => Math.round(v * 100) + '%'),
    cfg.look === 'detail' && set('Network', pick('tier', { auto: 'Automatic', high: 'Large', fast: 'Small' }), h('p', null, player?.info.using === 'off' ? 'Off for now: this device cannot keep up with it. The picture is scaled without it.' : player?.info.using ? `Using the ${player.info.using === 'high' ? 'large' : 'small'} one${player.info.cost ? `, ${player.info.cost.toFixed(1)} ms a frame on this device` : ''}.` : 'Automatic takes the large one if this device can keep up.')),
    cfg.look !== 'pixels' && h('fieldset', null, h('div.name', null, 'Compare with the original pixels'), h('input', { type: 'range', min: 0, max: 1, step: 0.005, value: player?.split ?? 0, 'aria-label': 'Compare', oninput: (e) => { if (player) { player.split = +e.target.value; player.look({ split: player.split }); } } })),
    set('Size', pick('fit', { fill: 'Fill', whole: 'Whole pixels', half: 'Small' })),
    set('Phone keys', pick('keypad', { all: 'All', few: 'Without digits', none: 'None' })), toggle('stats', 'Show frame rate'),
  ],
  Game: () => [
    suite.length > 1 && set('Start', pick('midlet', suite.map(([n, what], i) => [i ? n : 0, what.split(',')[0].trim() || `Program ${n}`]), true), h('p', null, 'This file holds more than one program.')),
    set('Screen', pick('screen', { auto: 'Automatic', ...Object.fromEntries(SIZES.map((s) => [s, s.replace('x', ' × ')])) }, true), h('p', null, `Running at ${size.replace('x', ' × ')}. Changing this restarts the game.`)),
    set('Speed', pick('speed', [[0.5, 'Half'], [1, 'Normal'], [2, 'Double'], [4, '4×']])),
    set('Frame limit', pick('frameMs', { 0: 'Automatic', 16: '60', 33: '30', 50: '20', 66: '15' }), h('p', null, 'For games that run too fast.')),
    set('Phone', pick('maker', [[0, 'Automatic'], [4, 'Nokia'], [1, 'Siemens'], [2, 'Motorola'], [3, 'Older Motorola']], true), h('p', null, 'Whose key codes the game gets. Automatic reads them from the game; try another if the arrows or soft keys do nothing. Changing this restarts the game.')),
    toggle('swift', 'Let it use the whole processor'),
    toggle('background', 'Keep running when the page is hidden'),
    h('button.key', { onclick: async () => { panel(false); await remember(); run(); } }, 'Restart the game'),
  ],
  Saves: () => {
    const box = h('div.states'), kept = h('div.kept'); states(box); keeping(kept);
    return [h('button.key', { onclick: keepState }, 'Save this moment'), h('p', null, 'The game’s own saves are kept without this. F5 saves a moment and F8 goes back to the latest one.'), box, kept];
  },
  Controls: () => {
    const p = pads.connected()[0], cell = (map, name, one) => {
      const has = Object.keys(cfg[map]).filter((c) => cfg[map][c] === name);
      const wait = waiting?.map === map && waiting.name === name;
      return h('td', null, h('button', { className: wait ? 'key wait' : 'key', 'data-f': map + name, onclick: () => { waiting = { map, name }; fill(); } }, wait ? `Press a ${one}` : has.map((c) => (map === 'pad' ? inputName(c, p?.id) : codeName(c))).join(', ') || 'None'));
    };
    return [
      touch.matches && navigator.vibrate && set('Vibrate when a key is pressed', pick('tick', [[0, 'Off'], [12, 'Light'], [25, 'Strong']])),
      h('fieldset', null, h('p', null, p ? `Connected: ${p.id.replace(/\s*\(.*/, '')}` : 'No controller found. Connect one and press a button on it.')),
      set('Stick diagonals', pick('diagonals', { arrows: 'Two arrows', numbers: '1 3 7 9', off: 'None' }), h('p', null, 'Many games jump or strafe on the number keys. Pick 1 3 7 9 for those.')),
      slide('dead', 'Stick travel before it counts', 0.1, 0.8, 0.05, (v) => Math.round(v * 100) + '%'),
      toggle('rumble', touch.matches ? 'Vibrate when the game does' : 'Rumble when the phone would vibrate'),
      h('table.map', null, h('thead', null, h('tr', null, h('th', null, 'Phone key'), h('th', null, 'Keyboard'), h('th', null, 'Controller'))),
        h('tbody', null, KEYS.map(([n, , l]) => h('tr', null, h('th', null, l), cell('keyboard', n, 'key'), cell('pad', n, 'button'))))),
      h('p', null, 'Click a cell and press what should work it. Delete clears it.'),
      h('button.key', { onclick: () => { conf.set('keyboard', conf.DEFAULTS.keyboard); change('pad', conf.DEFAULTS.pad); } }, 'Reset controls'),
    ];
  },
  Sound: () => [slide('volume', 'Volume', 0, 1, 0.05, (v) => Math.round(v * 100) + '%')],
};
/** How much room downloaded games may take. */
async function keeping(box) {
  const [now, mb] = await Promise.all([keep.held(), keep.limit()]);
  const again = (f) => async () => { await f(); keeping(box); };
  box.replaceChildren(set('Downloaded games', h('div.pick', { role: 'group' }, keep.LIMITS.map((n) => h('button', { 'aria-pressed': String(n === mb), onclick: again(() => keep.setLimit(n)) }, `${n} MB`))),
    h('p', null, now.games ? `${now.games === 1 ? 'One game takes' : `${now.games} games take`} ${kb(now.bytes)}. What is here opens at once, even without a connection. Past the limit, the ones unused the longest go. Saves always stay.` : 'None yet. A game you open is kept here, so it is downloaded once. Saves always stay.')),
    ...(now.games ? [h('button.key', { onclick: again(keep.clear) }, 'Remove downloaded games')] : []));
}
function fill() {
  const f = document.activeElement?.dataset?.f, top = $('panel').scrollTop;
  $('panel').replaceChildren(
    h('div.tabs', { role: 'tablist' }, Object.keys(TABS).map((t) => h('button', { role: 'tab', 'aria-selected': String(t === tab), onclick: () => step(t), 'data-f': 'tab' + t }, t))),
    ...TABS[tab]().filter(Boolean),
    ['Picture', 'Controls', 'Sound'].includes(tab) ? h('button.toggle', { role: 'switch', 'aria-checked': String(conf.alone()), 'data-f': 'alone', onclick: () => { conf.keepAlone(!conf.alone()); fill(); }, style: 'margin-top:1.5rem' }, 'Only for this game', h('i')) : '');
  if (f) $('panel').querySelector(`[data-f="${f}"]`)?.focus();
  $('panel').scrollTop = top;
}
/** Goes to a tab by name, or by one to either side. */
export function step(t) {
  const names = Object.keys(TABS);
  tab = typeof t === 'number' ? names[(names.indexOf(tab) + t + names.length) % names.length] : t;
  waiting = null; fill(); $('panel').scrollTop = 0;
  $('panel').querySelector('[aria-selected=true]').focus();
}
/** Gives an input to the key that waits for one. True when it was used. */
export function bind(map, input) {
  if (!waiting) return false;
  if (waiting.map !== map) return map === 'pad';
  const next = { ...cfg[map] }, clear = input === 'Delete' || input === 'Backspace';
  if (input !== 'Escape') {
    for (const k in next) if (next[k] === waiting.name) delete next[k];
    if (!clear) next[input] = waiting.name;
    conf.set(map, next);
  }
  waiting = null; fill();
  return true;
}
/** Small labels on the phone keys: the keyboard, or the controller once it is used. */
export function hints(pad) {
  const map = pad ? cfg.pad : cfg.keyboard;
  for (const [n] of KEYS) {
    const c = Object.keys(map).find((k) => map[k] === n), t = c ? (pad ? inputName(c, pad.id).replace('Left stick ', 'L ').replace('Right stick ', 'R ') : codeName(c)) : '';
    for (const e of document.querySelectorAll('#phone .k-' + n)) { e.dataset.was ??= e.textContent; e.textContent = pad || !/^\d$/.test(n) ? t : e.dataset.was; }
  }
}

// Save states.

export async function keepState() {
  if (!player || player.over) return;
  const [shot, s, b] = await Promise.all([player.ask('shot'), player.ask('snapshot'), buildId()]);
  const thumb = await new Promise((ok) => picture(shot).toBlob(ok, 'image/webp', 0.85)), { memory, ...rest } = s;
  await store.put('states', `${game.id}/${Date.now()}`, { when: Date.now(), thumb, build: b, ...rest, size: size, data: await zip(memory) });
  store.settle(); say('Moment saved');
  if (!$('panel').hidden && tab === 'Saves') fill();
}
export async function lastState() {
  const s = (await store.under('states', game.id + '/')).pop();
  if (s) goTo(s[1]); else say('No saved moment yet. F5 saves one.');
}
async function goTo(s) {
  if (s.build !== await buildId()) { say('This moment was saved by another version of the emulator and cannot be opened.', 5000); return; }
  panel(false);
  await run({ ...s, memory: await unzip(s.data) });
  say('Back at the saved moment');
}
async function states(box) {
  const l = (await store.under('states', game.id + '/')).reverse();
  box.replaceChildren(...l.map(([k, s]) => h('div', null,
    h('button.load', { onclick: () => goTo(s) }, h('div.glass', null, h('img', { src: URL.createObjectURL(s.thumb), alt: '' })), new Date(s.when).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })),
    h('button.gone.key', { 'aria-label': 'Delete', onclick: async () => { await store.del('states', k); fill(); } }, 'Delete'))));
}
