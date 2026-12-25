// A well-known game picked at random and already in play, for the landing page.
//
//   const s = new Showcase(holder, { look: { look: 'detail' } });
//   s.addEventListener('phase', ({ detail }) => …);   s.open();
//
// The phases, in `detail.name` with the game in `detail.game`:
//   fetching  its JAR is on the way from the Internet Archive; `part` runs from 0 to 1
//   starting  it is taken through its menus out of sight; `part` again
//   playing   there is a picture, and it plays by itself until a key is pressed (event `taken`)
//   failed    it could not be had. The next one is tried by itself, and Red Route, which is part
//             of the site, comes last, so that this ends in `playing` whenever the emulator runs.
//   broken    not even that: `error` says why
// While one plays, the next visit's game is fetched, so that it starts at once.
import * as store from './store.js';
import * as keep from './keep.js';
import { Player } from './player.js';

const HERE = new URL('..', import.meta.url).href;
/** Where `file` of a game in catalog/showcase.json is, unless it is a whole address. */
export const BASE = 'https://archive.org/download/1000_J2ME_Games_Pack/1000JavaGames.zip/';
const OWN = { title: 'Red Route', maker: 'JASM', url: HERE + 'demo/red-route.jar', size: 82558, screen: '240x320', own: true };
const TRIES = 2, SLOW = 15000; // games tried before Red Route, and how long one may send nothing
const address = (g) => g.url ?? (/^https:/.test(g.file) ? g.file : BASE + g.file.split('/').map(encodeURIComponent).join('/'));
const key = (g) => 'archive/' + g.file; // as the app's library calls it, so a game got here is there too

/** Fetches a JAR, telling `on` how much of it is there. */
async function fetchJar(g, on, signal) {
  const stuck = new AbortController(), all = AbortSignal.any([signal, stuck.signal]);
  let t; const alive = () => { clearTimeout(t); t = setTimeout(() => stuck.abort(new Error('The Internet Archive is taking too long.')), SLOW); };
  try {
    alive();
    const r = await fetch(address(g), { signal: all });
    if (!r.ok) throw new Error(`${new URL(r.url).hostname} answered ${r.status}.`);
    const parts = [], from = r.body.getReader();
    let n = 0;
    for (;;) { const { done, value } = await from.read(); if (done) break; alive(); parts.push(value); n += value.length; on?.(Math.min(1, n / g.size)); }
    const jar = await new Blob(parts).arrayBuffer();
    if (n < 4 || new DataView(jar).getUint16(0) !== 0x504b) throw new Error('What came was not a JAR.');
    return jar;
  } finally { clearTimeout(t); }
}

export class Showcase extends EventTarget {
  /** `options` go to the Player: `look`, `silent` (true unless given). */
  constructor(holder, options = {}) { super(); this.holder = holder; this.options = { silent: true, ...options }; this.player = this.game = null; this.phase = ''; this.turn = null; }
  /** All the games there are to pick from. */
  static list() { return Showcase.games ??= fetch(HERE + 'catalog/showcase.json').then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }); }
  tell(name, detail) { this.phase = name; this.dispatchEvent(new CustomEvent('phase', { detail: { name, game: this.game, ...detail } })); }

  /** Opens `game`, or one at random. Opening another one ends the last. */
  async open(game) {
    this.close();
    const { signal } = this.turn = new AbortController();
    const games = await Showcase.list().catch(() => []), last = await store.get('kv', 'showcase').catch(() => null) ?? {};
    if (signal.aborted) return;
    const rest = games.filter((g) => g.title !== last.shown).sort(() => Math.random() - 0.5);
    const next = rest.findIndex((g) => g.title === last.next); // the one fetched on the last visit
    if (next > 0) rest.unshift(...rest.splice(next, 1));
    const line = [...(game ? [game] : []), ...(navigator.onLine || next >= 0 ? rest.filter((g) => g !== game).slice(0, TRIES - (game ? 1 : 0)) : []), OWN];
    for (const g of line) {
      this.game = g;
      try { await this.try(g, signal); this.after(games, g, signal); return; }
      catch (e) {
        if (signal.aborted) return;
        this.player?.close(); this.player = null;
        this.tell(g === OWN ? 'broken' : 'failed', { error: e.message });
      }
    }
  }
  async try(g, signal) {
    let jar = g.own ? null : await keep.jars.read(key(g));
    if (!jar) {
      this.tell('fetching', { part: 0 });
      jar = await fetchJar(g, (part) => this.tell('fetching', { part }), signal);
    } else g = { ...g, had: true };
    signal.throwIfAborted();
    this.tell('starting', { part: 0 });
    const [width, height] = g.screen.split('x').map(Number), attrs = Object.entries(g.attrs ?? {}).map(([k, v]) => `${k}: ${v}\n`).join('');
    await new Promise((ok, no) => {
      const p = this.player = new Player(this.holder, { can: 0, ...this.options, jar, attrs, width, height, opening: g.opening, digits: g.digits });
      const end = setTimeout(() => no(new Error('It did not start.')), 40000);
      signal.addEventListener('abort', () => { clearTimeout(end); no(signal.reason); }, { once: true });
      p.addEventListener('opening', (e) => this.tell('starting', { part: e.detail.part }));
      p.addEventListener('lively', () => { clearTimeout(end); if (!signal.aborted) { this.tell('playing'); ok(); } });
      p.addEventListener('taken', () => this.dispatchEvent(new CustomEvent('taken')));
      p.addEventListener('state', ({ detail: s }) => {
        if (!s.fault && !s.ended) return;
        clearTimeout(end); no(new Error(s.fault || 'The game ended.'));
        if (this.phase === 'playing' && !signal.aborted) this.open(); // left by its own menu: another one
      });
    });
    if (!g.own && !g.had) keep.jars.write(key(g), jar).catch(() => {}); // only now is it known to be a game
  }
  /** Fetches the next visit's game, unless the visitor's connection is paid for by the byte. */
  async after(games, g, signal) {
    const others = games.filter((x) => x !== g && x.title !== g.title), next = others[Math.floor(Math.random() * others.length)];
    await store.put('kv', 'showcase', { shown: g.title, next: next?.title }).catch(() => {});
    if (!next || navigator.connection?.saveData) return;
    await new Promise((ok) => setTimeout(ok, 4000));
    if (signal.aborted || await keep.jars.read(key(next))) return;
    fetchJar(next, null, signal).then((jar) => keep.jars.write(key(next), jar)).catch(() => {});
  }
  close() { this.turn?.abort(new Error('closed')); this.turn = null; this.player?.close(); this.player = null; }
}
