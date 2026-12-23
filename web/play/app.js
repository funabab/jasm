// Ties the shelf, the player, the keyboard and controllers together.
import * as conf from './config.js';
import * as library from './library.js';
import * as stage from './stage.js';
import { Pads } from '../js/pads.js';
import { $ } from './dom.js';

const { cfg } = conf;
await conf.start();
const pads = new Pads(input, (list) => { if (stage.game) stage.hints(list[0]); });
stage.setup(pads, () => { location.hash = '#/'; });
stage.tunePads();

// Pages: #/ is the library, #/play/NAME a game, with ?from=ADDRESS when its source is not built in.
const launch = (g) => { const to = library.path(g); route.game = g; if (location.hash === to) route(); else location.hash = to; };
async function route() {
  const [, page, key, from] = /^#\/(\w*)\/?([^?]*)(?:\?from=(.*))?$/.exec(location.hash) ?? [];
  if (page === 'play') {
    const g = route.game ?? await library.named(decodeURIComponent(key), from && decodeURIComponent(from));
    route.game = null;
    if (g) { library.rest(true); return stage.start(g); }
    location.replace('#/');
    return;
  }
  if (stage.game) { await stage.stop(); await library.recent(); library.rest(false); }
  document.title = 'Games | Bloody Jasm';
}
addEventListener('hashchange', route);
library.open(launch);
route();

// Keyboard.
const typing = (e) => e.target.matches?.('input[type=text], input[type=search]');
addEventListener('keydown', (e) => {
  if (e.metaKey || e.altKey || (e.ctrlKey && e.code !== 'ControlLeft')) return;
  const p = stage.player;
  if (stage.game) {
    if (stage.bind('keyboard', e.code)) { e.preventDefault(); return; }
    if (e.code === 'Escape') { e.preventDefault(); stage.panel($('panel').hidden); return; }
    if (!$('panel').hidden) { arrows(e); return; }
    if (e.code === 'F5') { e.preventDefault(); stage.keepState(); return; }
    if (e.code === 'F8') { e.preventDefault(); stage.lastState(); return; }
    if (!p) return;
    if (p.info.typing && (e.key.length === 1 || e.key === 'Backspace')) { e.preventDefault(); p.type(e.key === 'Backspace' ? '\b' : e.key); return; }
    const k = cfg.keyboard[e.code];
    if (k) { e.preventDefault(); if (!e.repeat) p.press(k, e.code, true); } else if (e.code === 'KeyF') stage.full();
    return;
  }
  if ($('adder').open || typing(e)) { if (e.key === 'Escape' && typing(e)) e.target.blur(); if (e.key === 'ArrowDown' && e.target.id === 'find') { e.preventDefault(); $('list').querySelector('button')?.focus(); } return; }
  if (e.key === '/') { e.preventDefault(); $('find').focus(); }
  else arrows(e);
});
addEventListener('keyup', (e) => { const k = cfg.keyboard[e.code]; if (k) stage.player?.press(k, e.code, false); });
addEventListener('blur', () => stage.player?.presser.clear());
function arrows(e) {
  const d = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }[e.key];
  if (!d || (e.target.type === 'range' && (d === 'left' || d === 'right'))) return;
  if (move(d)) e.preventDefault();
}

// Moving around the page with arrows or a controller.
function move(d) {
  const root = document.querySelector(':popover-open') ?? ($('adder').open ? $('adder') : !$('panel').hidden ? $('panel') : stage.game ? $('stage') : $('shelf'));
  const all = [...root.querySelectorAll('button, input, a[href]')].filter((e) => !e.disabled && e.offsetParent);
  const from = root.contains(document.activeElement) && document.activeElement !== document.body ? document.activeElement : null;
  if (!from) { (root.querySelector('#list [aria-current=true], #list button, .pop button') ?? all[0])?.focus(); return true; }
  const a = from.getBoundingClientRect(), [ax, ay] = [(a.left + a.right) / 2, (a.top + a.bottom) / 2];
  let best, score = Infinity;
  for (const e of all) {
    if (e === from) continue;
    const b = e.getBoundingClientRect(), dx = (b.left + b.right) / 2 - ax, dy = (b.top + b.bottom) / 2 - ay;
    const gap = { up: a.top - b.bottom, down: b.top - a.bottom, left: a.left - b.right, right: b.left - a.right }[d];
    if (gap < -6) continue;
    const side = d === 'up' || d === 'down' ? Math.max(0, b.left - a.right, a.left - b.right) * 3 + Math.abs(dx) * 0.4 : Math.max(0, b.top - a.bottom, a.top - b.bottom) * 8 + Math.abs(dy) * 0.4;
    const s = Math.max(gap, 0) + side;
    if (s < score) { score = s; best = e; }
  }
  best?.focus({ preventScroll: true });
  best?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  return !!best;
}

// Controllers.
const held = new Set();
let again;
const DIAG = { 'up-left': '1', 'up-right': '3', 'down-left': '7', 'down-right': '9' };
function input(name, down, pad) {
  if (down) held.add(name); else held.delete(name);
  if (stage.game && down && stage.bind('pad', name)) return;
  const menu = down && (name === 'b16' || (held.has('b8') && held.has('b9')));
  if (stage.game && menu) { stage.player?.presser.clear(); stage.panel($('panel').hidden); return; }
  if (stage.player && $('panel').hidden && !stage.player.over) {
    if (down) stage.byPad(true);
    if (down && pad !== input.pad) { input.pad = pad; stage.hints(pad); }
    play(name, down); return;
  }
  walk(name, down);
}
function play(name, down) {
  const p = stage.player, k = cfg.pad[name];
  if (!k) return;
  const dirs = ['up', 'down', 'left', 'right'];
  if (cfg.diagonals !== 'numbers' || !dirs.includes(k)) { p.press(k, name, down); return; }
  // Two directions at once become one of the corner keys.
  const on = dirs.filter((d) => [...held].some((i) => cfg.pad[i] === d)), v = on.find((d) => d === 'up' || d === 'down'), s = on.find((d) => d === 'left' || d === 'right');
  const corner = v && s ? DIAG[`${v}-${s}`] : null;
  for (const c of Object.values(DIAG)) p.press(c, 'corner', c === corner);
  for (const d of dirs) p.press(d, 'pad', !corner && on.includes(d));
}
function walk(name, down) {
  const d = { b12: 'up', b13: 'down', b14: 'left', b15: 'right', 'l-up': 'up', 'l-down': 'down', 'l-left': 'left', 'l-right': 'right' }[name];
  clearTimeout(again);
  if (!down) return;
  const el = document.activeElement;
  if (d) {
    const go = () => {
      if (el?.type === 'range' && document.activeElement === el && (d === 'left' || d === 'right')) { d === 'left' ? el.stepDown() : el.stepUp(); el.dispatchEvent(new Event('input')); } else move(d);
    };
    go();
    const repeat = () => { go(); again = setTimeout(repeat, 90); };
    again = setTimeout(repeat, 380);
  } else if (name === 'b0') { if (el && el !== document.body) el.click(); else move('down'); }
  else if (name === 'b1') { const pop = document.querySelector(':popover-open'); if (pop) pop.hidePopover(); else if ($('adder').open) $('adder').close(); else if (!$('panel').hidden) stage.panel(false); else if (stage.game) location.hash = '#/'; else scrollTo({ top: 0, behavior: 'smooth' }); }
  else if (name === 'b4' || name === 'b5') { if (!$('panel').hidden) stage.step(name === 'b4' ? -1 : 1); else for (let i = 0; i < 4; i++) move(name === 'b4' ? 'up' : 'down'); }
  else if (name === 'b3' && !stage.game) $('find').focus();
}

navigator.serviceWorker?.register('../sw.js').catch(() => {});
// Installed, the app can be what opens JAR files.
window.launchQueue?.setConsumer(async ({ files }) => { if (files.length) library.take(await Promise.all(files.map((f) => f.getFile()))); });
