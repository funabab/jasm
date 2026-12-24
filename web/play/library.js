// The library: a drawer of titles, and one screen that plays whichever is picked.
import * as store from '../js/store.js';
import * as sources from '../js/sources/index.js';
import * as folder from '../js/sources/folder.js';
import * as mine from '../js/sources/mine.js';
import { probe, load } from '../js/core.js';
import { Player } from '../js/player.js';
import { fromFile } from '../js/sources/index.js';
import { h, $, icon, kb } from './dom.js';

const MINE = { id: 'mine', kind: 'mine', name: 'Added files' };
let places = [], games = new Map(), at = 'all', maker = '', launch, seen = [];
const bad = new Map();

export async function open(onLaunch) {
  launch = onLaunch;
  const [fixed, added] = await Promise.all([
    fetch('../sources.json').then((r) => r.json()).catch(() => []),
    store.get('kv', 'sources').then((s) => s ?? []),
  ]);
  for (const s of fixed) if (s.url) s.url = new URL('../' + s.url, location.href.split('#')[0]).href;
  places = [MINE, ...fixed.map((s) => ({ ...s, fixed: true })), ...added];
  $('find').oninput = draw;
  $('add').onclick = adder;
  $('files').onchange = (e) => { take([...e.target.files]); e.target.value = ''; };
  for (const [pop, by, side] of [['places', 'from', 'left'], ['makers', 'by', 'right']]) $(pop).addEventListener('beforetoggle', (e) => {
    if (e.newState !== 'open') return;
    const r = $(by).getBoundingClientRect(), s = $(pop).style;
    s.top = r.bottom + 12 + 'px'; s[side] = (side === 'left' ? r.left - 8 : document.documentElement.clientWidth - r.right) + 'px';
    s.maxHeight = `calc(100vh - ${r.bottom + 28}px)`;
  });
  $('play').onclick = () => picked && start(picked, document.querySelector('#look .window'));
  document.querySelector('#look .window').onclick = $('play').onclick;
  $('link').onclick = async () => { await navigator.clipboard.writeText(address(picked)); $('link').classList.add('on'); setTimeout(() => $('link').classList.remove('on'), 900); tell('Link copied'); };
  railing(); dropping(); draw(); recent();
  await Promise.all(places.map(refresh));
}

async function refresh(s) {
  bad.delete(s.id);
  try { games.set(s.id, await sources.list(s)); } catch (e) { bad.set(s.id, e); games.set(s.id, []); }
  draw();
}
const everything = () => [...games.values()].flat();
export const byId = (id) => everything().find((g) => g.id === id);
/** Finds the game an address names. `from` is where to look when no source here has it. */
export async function named(slug, from) {
  const find = () => everything().find((g) => g.slug === slug && (!from || sources.toAddress(g.source) === from)) ?? byId(slug);
  for (let i = 0; i < 100; i++) { const g = find(); if (g) return g; if (games.size >= places.length && places.length) break; await new Promise((ok) => setTimeout(ok, 100)); }
  const s = from && sources.fromAddress(from);
  if (s) return (await sources.list({ ...s, id: 'link' }).catch(() => [])).find((g) => g.slug === slug);
}
export function path(g) {
  const s = g.source.id && places.find((p) => p.id === g.source.id), where = !s?.fixed && sources.toAddress(g.source);
  return `#/play/${encodeURIComponent(g.slug ?? g.id)}${where ? `?from=${encodeURIComponent(where)}` : ''}`;
}
const address = (g) => new URL(path(g), location.href).href;
const shared = (g) => !!sources.toAddress(g.source);

let drawing;
function draw() { cancelAnimationFrame(drawing); drawing = requestAnimationFrame(paint); }
const order = new Intl.Collator('en', { numeric: true, sensitivity: 'base' }).compare;
const initial = (g) => /^[A-Z]/.exec(g.title.normalize('NFKD').toUpperCase())?.[0] ?? '#';
const rows = new Map();
function paint() {
  const q = $('find').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const pool = at === 'all' ? everything() : games.get(at) ?? [];
  const hit = pool.filter((g) => { const t = `${g.title} ${g.maker ?? ''}`.toLowerCase(); return q.every((w) => t.includes(w)); });
  const show = (maker ? hit.filter((g) => g.maker === maker) : hit).sort((a, b) => order(a.title, b.title));

  const line = (name, on, count, pick) => h('button', { 'aria-current': String(on), onclick: pick }, h('span', null, name), h('small', null, count));
  $('places').replaceChildren(...[{ id: 'all', name: 'All games' }, ...places].filter((s) => s.id !== 'mine' || games.get('mine')?.length).map((s) =>
    line(s.name, s.id === at, s.id === 'all' ? everything().length.toLocaleString() : bad.has(s.id) ? 'unavailable' : games.has(s.id) ? games.get(s.id).length.toLocaleString() : 'reading', () => { at = s.id; maker = ''; $('places').hidePopover(); draw(); })));
  const makers = new Map();
  for (const g of pool) if (g.maker) makers.set(g.maker, (makers.get(g.maker) ?? 0) + 1);
  const choose = (m) => () => { maker = m; $('makers').hidePopover(); draw(); };
  $('makers').replaceChildren(line('Every maker', !maker, pool.length.toLocaleString(), choose('')), ...[...makers].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1] || order(a[0], b[0])).map(([m, n]) => line(m, m === maker, n, choose(m))));
  $('by').hidden = makers.size < 2; $('maker').textContent = maker || 'Every maker';

  const here = places.find((s) => s.id === at);
  $('heading').textContent = here?.name ?? 'All games';
  $('count').textContent = show.length === pool.length ? pool.length.toLocaleString() : `${show.length.toLocaleString()} of ${pool.length.toLocaleString()}`;
  notice(here);
  $('recent').hidden = seen.length < 2 || at !== 'all' || !!maker || !!q.length;

  const groups = new Map();
  for (const g of show) { const l = initial(g); groups.has(l) ? groups.get(l).push(g) : groups.set(l, [g]); }
  if (groups.has('#')) { const n = groups.get('#'); groups.delete('#'); groups.set('#', n); }
  const split = show.length > 60;
  rows.clear();
  $('list').replaceChildren(...(split ? [...groups] : [['', show]]).map(([l, list]) => h('section', { 'data-l': l }, split && h('h2', null, l), h('div.titles', null, list.map(row)))));
  $('rail').hidden = !split;
  for (const b of $('rail').querySelectorAll('button')) b.disabled = !groups.has(b.textContent);
  follow(); mark();
  if (!picked && games.size) {
    const known = everything().filter((g) => g.maker && g.screen === '240x320').slice(0, 60);
    const g = (seen[0] && (byId(seen[0].id) ?? seen[0])) || known[Math.floor(Date.now() / 864e5) * 7 % known.length];
    if (g) pick(g);
  }
}
function row(g) {
  const e = h('button.title', {
    // A click picks; a click on the picked one, or Enter, plays.
    onclick: (x) => { if (picked?.id === g.id || !x.detail || !$('look').offsetParent) start(g, picked?.id === g.id && document.querySelector('#look .window')); else pick(g); },
    onfocus: () => { if (e.matches(':focus-visible')) pick(g, 350); },
  }, h('b', null, g.title), h('small', null, g.maker ?? (g.size ? kb(g.size) : g.source.name)), h('span.run', null, icon('play')));
  rows.set(g.id, e);
  return e;
}
function mark() { for (const [id, e] of rows) e.setAttribute('aria-current', String(id === picked?.id)); }

function notice(s) {
  const n = $('notice'), e = s && bad.get(s.id), kids = [];
  if (e) {
    kids.push(e.message, h('br'));
    kids.push(e.ask
      ? h('button.key', { onclick: async () => { if (await folder.allowed(s, true)) refresh(s); } }, 'Allow reading')
      : h('button.key', { onclick: () => refresh(s) }, 'Try again'));
  }
  if (s && !s.fixed && s.id !== 'mine') kids.push(h('button.quiet', { onclick: () => forget(s) }, 'Remove this source'));
  if (!kids.length && $('find').value && !$('list').children.length && games.size) kids.push('No game matches this search.');
  n.hidden = !kids.length; n.replaceChildren(...kids);
}
async function forget(s) {
  places = places.filter((p) => p !== s); games.delete(s.id); bad.delete(s.id); at = 'all';
  await remember(); draw();
}
const remember = () => store.put('kv', 'sources', places.filter((p) => !p.fixed && p.id !== 'mine'));

// The letters are a slider: drag along them, or press one.
let cap;
function railing() {
  const rail = $('rail'); cap = h('i.cap');
  rail.append(cap, ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ#'.split('').map((l) => h('button', { tabIndex: -1, 'data-l': l }, l)));
  let down = false;
  const go = (e) => {
    const all = [...rail.querySelectorAll('button:not(:disabled)')], up = upright(), gap = (b) => { const r = b.getBoundingClientRect(); return up ? Math.abs((r.top + r.bottom) / 2 - e.clientY) : Math.abs((r.left + r.right) / 2 - e.clientX); };
    const l = all.reduce((a, b) => (gap(b) < gap(a) ? b : a)).dataset.l, s = document.querySelector(`#list [data-l="${l}"]`);
    if (s) scrollTo({ top: s.getBoundingClientRect().top + scrollY - line() - 14, behavior: 'instant' });
    // Reaching the bottom can leave a late letter below the top line, so the cap goes where the finger is.
    place(l);
  };
  rail.addEventListener('pointerdown', (e) => { e.preventDefault(); down = true; rail.setPointerCapture(e.pointerId); go(e); go(e); });
  rail.addEventListener('pointermove', (e) => { if (down) go(e); });
  for (const t of ['pointerup', 'pointercancel']) rail.addEventListener(t, () => { down = false; });
  addEventListener('scroll', () => { $('shelf').classList.toggle('moved', scrollY > 8); if (!down) follow(); }, { passive: true });
  addEventListener('resize', follow);
}
const upright = () => getComputedStyle($('rail')).flexDirection === 'column';
const line = () => (upright() ? document.querySelector('.mast').offsetHeight : $('rail').getBoundingClientRect().bottom);
function place(l) {
  const b = $('rail').querySelector(`button[data-l="${l}"]`); if (!b) return;
  cap.style.translate = upright() ? `0 ${b.offsetTop + b.offsetHeight / 2 - cap.offsetHeight / 2}px` : `${b.offsetLeft + b.offsetWidth / 2 - cap.offsetWidth / 2}px 0`; cap.textContent = l;
}
function follow() {
  if ($('rail').hidden) return;
  const top = line() + 40;
  let l; for (const s of $('list').children) { if (!l || s.getBoundingClientRect().top <= top) l = s.dataset.l; else break; }
  if (l) place(l);
}

// The preview: fetches the picked game and lets it run, pressing a key now and then.
let picked = null, show = null, wait, turn = 0;
export function pick(g, delay = 0) {
  if (picked?.id === g.id) return;
  picked = g; mark();
  const last = seen.find((s) => s.id === g.id);
  document.querySelector('#look h2').textContent = g.title;
  document.querySelector('#look .what p').textContent = [g.maker, g.size && kb(g.size), last && spent(last)].filter(Boolean).join(' · ');
  $('play').lastChild.textContent = last ? 'Continue' : 'Play'; $('link').hidden = !shared(g);
  screenful(g, last);
  clearTimeout(wait); wait = setTimeout(() => preview(g), delay);
}
function screenful(g, last) {
  const [w, t] = (g.screen ?? '240x320').split('x').map(Number), box = document.querySelector('#look .window'), poster = last?.thumb ? URL.createObjectURL(last.thumb) : g.cover;
  box.style.setProperty('--r', w / t); box.classList.remove('on');
  box.style.backgroundImage = poster ? `url("${poster}")` : '';
  $('boot').hidden = false; $('boot').classList.toggle('over', !!poster);
  $('boot').children[0].textContent = g.title; $('boot').children[1].textContent = `Fetching from ${g.source.name}`; $('boot').children[2].hidden = false;
}
async function preview(g) {
  const n = ++turn, off = () => n !== turn;
  show?.close(); show = null;
  if (!$('look').offsetParent) return;
  const fail = (t) => { if (off()) return; $('boot').hidden = false; $('boot').children[1].textContent = t; $('boot').children[2].hidden = true; };
  try {
    const own = ['folder', 'mine'].includes(g.source.kind);
    let jar = !own && await store.get('jars', g.id) || null;
    if (off()) return;
    if (!jar) { jar = await sources.open(g); if (!own) store.put('jars', g.id, jar).catch(() => {}); }
    const attrs = await sources.attrs(g);
    if (off()) return;
    await load(() => fetch('../bin/jasm.wasm'));
    const [width, height] = (g.screen || probe(jar).screen || '240x320').split('x').map(Number);
    if (off()) return;
    const p = show = new Player($('reel'), { jar, attrs, width, height, silent: true });
    document.querySelector('#look .window').style.setProperty('--r', width / height);
    p.addEventListener('opened', () => { if (!off()) { $('boot').children[1].textContent = 'Starting'; setTimeout(() => !off() && p.emit('lively'), 9000); } });
    p.addEventListener('lively', () => { if (!off()) { $('boot').hidden = true; document.querySelector('#look .window').classList.add('on'); } });
    p.addEventListener('state', ({ detail: s }) => { if (s.fault) fail('The preview stopped. Play may still work.'); else if (s.ended && !off()) preview(g); });
    demo(p, () => !off() && show === p);
  } catch (e) { fail(e.message); }
}
/** Gets a game past its questions and menus, then moves about in it. */
async function demo(p, on) {
  const rest = (ms) => new Promise((ok) => setTimeout(ok, ms)), tap = async (k, ms) => { p.press(k, 'demo', true); await rest(ms); p.press(k, 'demo', false); };
  await rest(3500);
  for (let i = 0; on(); i++) {
    if (p.paused) { await rest(500); continue; }
    if (i % 60 < 22) { await tap(['fire', 'softl', '5', 'fire', 'softr', 'down'][i % 6], 90); await rest(1100); } else { await tap(['right', 'fire', 'up', 'left', '5'][i % 5], 500); await rest(250); }
  }
}
/** Stops the preview while a game is played, and takes it up again after. */
export function rest(on) { if (on) { turn++; clearTimeout(wait); show?.close(); show = null; } else if (picked) { const g = picked; picked = null; pick(g, 300); } }
document.addEventListener('visibilitychange', () => show?.pause(document.hidden));
const spent = (g) => (g.secs < 90 ? 'just started' : `${Math.round(g.secs / 60)} min played`);

/** Opens a game. `art` is where its picture is now: it grows into the player from there. */
function start(g, art) {
  if (picked?.id !== g.id) picked = g;
  if (!document.startViewTransition || !art || matchMedia('(prefers-reduced-motion: reduce)').matches) { launch(g); return; }
  art.style.viewTransitionName = 'game';
  document.startViewTransition(async () => {
    launch(g);
    for (let i = 0; i < 40 && !document.querySelector('#holder .wait'); i++) await new Promise((ok) => setTimeout(ok, 10));
    art.style.viewTransitionName = '';
  }).finished.catch(() => {});
}
export async function recent() {
  seen = (await store.under('games', 'seen/')).map(([, g]) => g).sort((a, b) => b.last - a.last).slice(0, 12);
  $('recent').querySelector('.row').replaceChildren(...seen.map((g) => {
    const src = g.thumb ? URL.createObjectURL(g.thumb) : g.cover, art = h('div.art', null, src ? h('img', { src, alt: '' }) : h('span', null, g.title));
    return h('button.game', { title: g.title, onclick: () => start(byId(g.id) ?? g, art) }, art, h('b', null, g.title), h('small', null, spent(g)));
  }));
  draw();
}
function tell(t) { const e = $('told'); e.textContent = t; e.classList.add('on'); clearTimeout(tell.t); tell.t = setTimeout(() => e.classList.remove('on'), 1800); }

// Bringing games.
function adder() {
  const d = $('adder'), say = h('p.bad'), field = h('input', { type: 'text', id: 'where', placeholder: 'archive.org/details/…, github.com/…, or a .json address', spellcheck: false });
  const done = () => d.close();
  d.replaceChildren(h('header', null, h('h2', null, 'Add games'), h('button.key', { onclick: done }, 'Done')),
    h('div.ways', null,
      h('button.key', { onclick: () => { done(); $('files').click(); } }, h('b', null, 'JAR files'), h('span', null, 'Copied into this browser. You can also drop them on the page.')),
      folder.usable
        ? h('button.key', { onclick: async () => { try { const s = await folder.pick(); done(); await join(s); } catch (e) { if (e.name !== 'AbortError') say.textContent = e.message; } } }, h('b', null, 'A folder'), h('span', null, 'Read where it is. New JARs show up when you come back.'))
        : h('button.key', { disabled: true }, h('b', null, 'A folder'), h('span', null, 'This browser cannot open folders. Chrome and Edge can.'))),
    h('form', { onsubmit: async (e) => {
      e.preventDefault();
      const s = sources.fromAddress(field.value);
      if (!s) { say.textContent = 'That is not an address this page understands.'; return; }
      say.textContent = 'Reading the list…';
      try { await sources.list({ ...s, id: 'try' }); done(); await join(s); } catch (x) { say.textContent = x.message; }
    } }, h('label', { htmlFor: 'where' }, 'A place on the web'), h('div.line', null, field, h('button.key.red', null, 'Add')), say,
    h('p', null, 'Works with any Internet Archive item, any public GitHub repository, and a JSON list you host yourself.')));
  d.showModal();
}
async function join(s) {
  s.id = 's' + Date.now().toString(36);
  places.push(s); at = s.id;
  await remember(); await refresh(s);
}
export async function take(files) {
  await load(() => fetch('../bin/jasm.wasm'));
  const jads = files.filter((f) => /\.jad$/i.test(f.name)), jars = files.filter((f) => /\.jar$/i.test(f.name)), stem = (f) => f.name.toLowerCase().slice(0, -4);
  let last;
  for (const f of jars) {
    const b = await f.arrayBuffer();
    let facts = fromFile(f.name);
    try {
      const p = probe(b), get = (k) => new RegExp(`^${k}:\\s*(.+)$`, 'mi').exec(p.manifest)?.[1].trim();
      const named = get('MIDlet-Name');
      facts = { title: named && !/\w\.(ru|com|net|org|ua|cn)\b/i.test(named) ? named : facts.title, maker: get('MIDlet-Vendor'), screen: facts.screen ?? (p.screen || undefined) };
    } catch { /* the file name will do */ }
    const jad = jads.find((j) => stem(j) === stem(f)) ?? (jars.length === 1 && jads.length === 1 ? jads[0] : null);
    if (jad) facts.attrs = await jad.text();
    last = await mine.add(f.name, b, facts);
  }
  if (!last) return;
  at = 'mine';
  await refresh(MINE);
  if (jars.length === 1) launch(byId('mine/' + last));
}
function dropping() {
  let deep = 0;
  const has = (e) => e.dataTransfer?.types.includes('Files');
  addEventListener('dragenter', (e) => { if (has(e)) { e.preventDefault(); deep++; $('drop').hidden = false; } });
  addEventListener('dragleave', () => { if (--deep <= 0) { deep = 0; $('drop').hidden = true; } });
  addEventListener('dragover', (e) => { if (has(e)) e.preventDefault(); });
  addEventListener('drop', async (e) => {
    if (!has(e)) return;
    e.preventDefault(); deep = 0; $('drop').hidden = true;
    const files = [...e.dataTransfer.files], handles = await Promise.all([...e.dataTransfer.items].map((i) => i.getAsFileSystemHandle?.()));
    for (const d of handles.filter((x) => x?.kind === 'directory')) await join({ kind: 'folder', name: d.name, handle: d });
    await take(files);
  });
}
