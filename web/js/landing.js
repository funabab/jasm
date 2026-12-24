import * as sources from './sources/index.js';
import { load, probe } from './core.js';
import { Player, picture, volume } from './player.js';
import { KEYBOARD, PAD, KEYS, LABEL } from './keys.js';
import { Pads, brand, inputName } from './pads.js';
import { openScreen } from './screen.js';

const $ = (id) => document.getElementById(id), one = (q) => document.querySelector(q);

// The phone's keys.
const LETTERS = { 2: 'abc', 3: 'def', 4: 'ghi', 5: 'jkl', 6: 'mno', 7: 'pqrs', 8: 'tuv', 9: 'wxyz' }, cells = {};
function key(name, kind, face, under = '') {
  const b = document.createElement('button'), s = document.createElement('small');
  b.className = kind; b.setAttribute('aria-label', LABEL[name]); s.textContent = under; b.append(face, s);
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); press(name, 'finger', true); });
  for (const t of ['pointerup', 'pointercancel']) b.addEventListener(t, () => press(name, 'finger', false));
  b.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); e.stopPropagation(); press(name, 'focus', true); } });
  b.addEventListener('keyup', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.stopPropagation(); press(name, 'focus', false); } });
  cells[name] = b; b.was = under;
  return b;
}
const bar = () => document.createElement('i'), [left, right] = document.querySelectorAll('.side');
left.append(key('softl', 'key', bar(), 'Menu')); right.append(key('softr', 'key red', bar(), 'Back'));
const ok = key('fire', 'key ok', 'OK'); ok.lastChild.remove();
one('.ring').append(...['up', 'down', 'left', 'right'].map((d) => key(d, 'way ' + d, '')), ok);
for (const d of ['up', 'down', 'left', 'right']) cells[d].lastChild.remove();
one('.phone .pad').append(...'123456789'.split('').map((d) => key(d, 'key', d, LETTERS[d] ?? '')), key('star', 'key', '*'), key('0', 'key', '0'), key('hash', 'key', '#'));

// Red Route runs on it until another game is picked.
const demo = new Player($('live'), { jar: await fetch('demo/red-route.jar').then((r) => r.arrayBuffer()), width: 240, height: 320, silent: true, look: { light: matchMedia('(pointer: coarse)').matches } });
let on = demo, loud = false;
demo.addEventListener('buzz', (e) => pads.rumble(e.detail.ms));
function press(name, by, down) { cells[name]?.classList.toggle('on', down); on.press(name, by, down); }
addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.target.matches('input') || e.target.matches('a, button') && /Enter|Space/.test(e.code)) return;
  const k = KEYBOARD[e.code];
  if (!k || (scrollY > innerHeight * 0.6 && document.activeElement !== $('live'))) return;
  e.preventDefault(); if (!e.repeat) press(k, e.code, true);
});
addEventListener('keyup', (e) => { const k = KEYBOARD[e.code]; if (k) press(k, e.code, false); });
$('sound').onclick = () => {
  loud = !loud;
  $('sound').setAttribute('aria-pressed', loud);
  if (loud && !on.heard) { on.heard = true; on.listen(); }
  volume(loud ? 0.7 : 0);
};
let inView = true;
new IntersectionObserver(([e]) => { inView = e.isIntersecting; on.pause(!inView); }).observe(one('.phone'));

// Before and after: the busiest of a few moments of the demo.
demo.addEventListener('ready', async () => {
  let best, score = 0; const top = 112, rest = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 6; i++) {
    await rest(i ? 900 : 5000);
    const s = await demo.ask('shot'); if (!s) continue;
    const a = new Uint32Array(s.px.buffer, top * 960, 120 * 240), n = new Set(a).size;
    if (n > score) { score = n; best = s; }
  }
  if (!best) return;
  $('before').getContext('2d').drawImage(picture(best), 0, -top);
  const big = new OffscreenCanvas(960, 1280), net = await openScreen(big, (t) => fetch(`models/${t}.bin`).then((r) => r.arrayBuffer()));
  net.set({ tier: 'high' }); net.resize(960, 1280); net.frame(best.px, 240, 320);
  for (let i = 0; i < 100 && net.nets && !net.nets.high; i++) await rest(50);
  net.redraw?.();
  $('after').getContext('2d').drawImage(big, 0, -top * 4);
});
$('wipe').oninput = () => one('.zoom').style.setProperty('--at', $('wipe').value + '%');

// Games to try on the phone.
const [archive] = await fetch('sources.json').then((r) => r.json()), games = await sources.list(archive);
for (const e of document.querySelectorAll('.total')) e.textContent = games.length.toLocaleString('en');
const PICKS = ['assassins-creed-ii', 'bounce-tales', 'prince-of-persia', 'castlevania-aria', 'doom-rpg', 'asphalt-urban', 'metal-slug', 'rayman-3', 'tomb-raider', 'worms', 'splinter-cell-3', 'zuma', 'bejeweled', 'block-breaker', 'heroes', 'snake-ii', 'space-impact', 'might-and-magic', 'spider-man', 'soul-of-darkness'];
const some = [...new Set(PICKS.map((k) => games.find((g) => g.slug.startsWith(k) && g.title.length < 26 && g.screen === '240x320') ?? games.find((g) => g.slug.startsWith(k) && g.title.length < 26)).filter(Boolean))].slice(0, 18);
let turn = 0;
$('list').replaceChildren(...some.map((g) => {
  const a = Object.assign(document.createElement('a'), { href: `play/#/play/${g.slug}`, className: 'key', textContent: g.title });
  a.onclick = (e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || !one('.stand').offsetParent) return; e.preventDefault(); put(g, a); };
  const li = document.createElement('li'); li.append(a); return li;
}));
async function put(g, a) {
  const n = ++turn, off = () => n !== turn, [title, note] = $('boot').children;
  if (!inView) one('.stand').scrollIntoView({ behavior: 'smooth' });
  for (const x of $('list').querySelectorAll('a')) x.classList.toggle('on', x === a);
  $('large').href = a.href; $('large').hidden = false; $('large').textContent = `Play ${g.title} large`;
  title.textContent = g.title; note.textContent = 'Fetching from the Internet Archive'; $('boot').hidden = false;
  try {
    const jar = await sources.open(g), attrs = await sources.attrs(g); if (off()) return;
    await load(() => fetch('bin/jasm.wasm'));
    const [width, height] = (g.screen ?? probe(jar).screen ?? '240x320').split('x').map(Number);
    if (off()) return;
    if (on === demo) demo.pause(true); else on.close();
    const p = on = new Player($('live'), { jar, attrs, width, height, silent: !loud, look: { light: matchMedia('(pointer: coarse)').matches } }); p.heard = loud;
    const lit = () => { if (!off()) $('boot').hidden = true; };
    p.addEventListener('lively', lit); setTimeout(lit, 9000);
    p.addEventListener('state', ({ detail: s }) => { if ((s.fault || s.ended) && !off()) { note.textContent = s.fault ? 'This one stopped.' : 'The game has ended.'; $('boot').hidden = false; } });
    p.addEventListener('buzz', (e) => pads.rumble(e.detail.ms));
    p.pause(!inView); $('live').setAttribute('aria-label', g.title); $('live').focus({ preventScroll: true });
  } catch (e) { if (!off()) note.textContent = e.message; }
}

// Controllers: their button names appear on the keys while that part of the page is in view.
let named = false, id = 'xbox';
function names(yes) {
  named = yes;
  for (const [n] of KEYS) {
    const s = cells[n]?.querySelector('small'); if (!s) continue;
    const k = Object.keys(PAD).find((i) => PAD[i] === n);
    s.textContent = yes ? (k ? inputName(k, id).replace('Right stick ', 'RS ').replace('Left stick ', 'LS ') : '') : cells[n].was;
  }
}
new IntersectionObserver(([e]) => names(e.isIntersecting), { rootMargin: '-45% 0px -45% 0px' }).observe($('pad'));
const pads = new Pads((input, down, pad) => {
  if (down && pads.shown !== pad.id) { pads.shown = id = pad.id; names(named); $('padsays').textContent = `${brand(id) === 'Controller' ? 'Controller' : `${brand(id)} controller`} connected. Press anything.`; }
  if (PAD[input]) press(PAD[input], input, down);
}, () => {});
