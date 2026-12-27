// A well-known game picked at random and already in play, for the landing page.
//
//   const s = new Showcase(holder, { look: 'scalefx' });
//   s.addEventListener('phase', ({ detail }) => …);   s.open();
//
// The phases, in `detail.name` with the game in `detail.game`:
//   fetching  its JAR is on the way from the Internet Archive; `part` runs from 0 to 1
//   starting  it is taken through its menus out of sight; `part` again
//   playing   there is a picture, and it plays by itself until a key is pressed (event `taken`)
//   failed    it could not be had. The next one is tried by itself, and Red Route, which is part
//             of the site, comes last, so that this ends in `playing` whenever the emulator runs.
//   broken    not even that: `error` says why, `kind` as in trouble.js
// While one plays, the next visit's game is fetched, so that it starts at once.
import * as store from './store.js';
import * as keep from './keep.js';
import { Player } from './player.js';
import { Trouble, part, json } from './trouble.js';

const SOURCE = {
  kind: 'catalog',
  id: 'archive',
  name: 'Internet Archive',
  base: 'https://archive.org/download/1000_J2ME_Games_Pack/1000JavaGames.zip/',
  fixed: true,
};
const OWN = { title: 'Red Route', maker: 'JASM', size: 82558, screen: '240x320', own: true };
const TRIES = 2; // games tried before Red Route
const SILENT = 8000; // how long the Archive may send nothing before Red Route is shown instead
const isGames = (v) => Array.isArray(v) && v.every((g) => g?.title && g.file && g.screen);
const open = (g, on) =>
  g.own
    ? part(new URL('../demo/red-route.jar', import.meta.url)).then((r) => r.arrayBuffer())
    : keep.fetched(g, { on });

export class Showcase extends EventTarget {
  /** `options` go to the Player: `look`, `silent` (true unless given). */
  constructor(holder, options = {}) {
    super();
    this.holder = holder;
    this.options = { silent: true, ...options };
    this.player = this.game = null;
    this.phase = '';
    this.turn = null;
  }
  /** All the games there are to pick from, under the names the library's list gives them, so that a game got here is there too. */
  static list() {
    return (Showcase.games ??= json(new URL('../catalog/showcase.json', import.meta.url), isGames)
      .then((all) => all.map((g) => ({ ...g, id: 'archive/' + g.file, source: SOURCE })))
      .catch((e) => {
        Showcase.games = null;
        throw e;
      }));
  }
  tell(name, detail) {
    this.phase = name;
    this.dispatchEvent(new CustomEvent('phase', { detail: { name, game: this.game, ...detail } }));
  }

  /** Opens `game`, or one at random. Opening another one ends the last. */
  async open(game) {
    this.close();
    const { signal } = (this.turn = new AbortController());
    const games = await Showcase.list().catch(() => []);
    const last = (await store.get('kv', 'showcase').catch(() => null)) ?? {};
    if (signal.aborted) return;
    const rest = games.filter((g) => g.title !== last.shown).sort(() => Math.random() - 0.5);
    const next = rest.findIndex((g) => g.title === last.next); // the one fetched on the last visit
    if (next > 0) rest.unshift(...rest.splice(next, 1));
    const line = [
      ...(game ? [game] : []),
      ...(navigator.onLine || next >= 0 ? rest.filter((g) => g !== game).slice(0, TRIES - (game ? 1 : 0)) : []),
      OWN,
    ];
    let away = false;
    for (const g of line) {
      if (away && g !== OWN) continue; // the next one would come from the same place
      this.game = g;
      try {
        await this.try(g, signal);
        this.after(games, g, signal);
        return;
      } catch (e) {
        if (signal.aborted) return;
        this.player?.close();
        this.player = null;
        away = e.kind === 'away' || e.kind === 'offline';
        this.tell(g === OWN ? 'broken' : 'failed', { error: e.message, kind: e.kind });
      }
    }
  }
  async try(g, signal) {
    // A game that is here already comes at once and is not said to be fetched.
    const wait = setTimeout(() => {
      if (!signal.aborted) this.tell('fetching', { part: 0 });
    }, 60);
    let late;
    const jar = await Promise.race([
      open(g, (share) => {
        clearTimeout(late);
        if (!signal.aborted) this.tell('fetching', { part: share });
      }),
      new Promise((_, no) => {
        if (!g.own) late = setTimeout(() => no(new Trouble('away', 'Nothing came.')), SILENT);
      }),
    ]).finally(() => {
      clearTimeout(wait);
      clearTimeout(late);
    });
    signal.throwIfAborted();
    this.tell('starting', { part: 0 });
    const [width, height] = g.screen.split('x').map(Number);
    const attrs = Object.entries(g.attrs ?? {})
      .map(([k, v]) => `${k}: ${v}\n`)
      .join('');
    await new Promise((ok, no) => {
      const p = (this.player = new Player(this.holder, {
        can: 0,
        ...this.options,
        jar,
        attrs,
        width,
        height,
        opening: g.opening,
        digits: g.digits,
      }));
      const end = setTimeout(() => no(new Error('It did not start.')), 40000);
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(end);
          no(signal.reason);
        },
        { once: true },
      );
      p.addEventListener('opening', (e) => this.tell('starting', { part: e.detail.part }));
      p.addEventListener('lively', () => {
        clearTimeout(end);
        if (!signal.aborted) {
          this.tell('playing');
          ok();
        }
      });
      p.addEventListener('taken', () => this.dispatchEvent(new CustomEvent('taken')));
      p.addEventListener('state', ({ detail: s }) => {
        if (!s.fault && !s.ended) return;
        clearTimeout(end);
        no(new Trouble(s.kind, s.fault || 'The game ended.'));
        if (this.phase === 'playing' && !signal.aborted) this.open(); // left by its own menu: another one
      });
    });
  }
  /** Fetches the next visit's game, unless the visitor's connection is paid for by the byte. */
  async after(games, g, signal) {
    const others = games.filter((x) => x !== g && x.title !== g.title);
    const next = others[Math.floor(Math.random() * others.length)];
    await store.put('kv', 'showcase', { shown: g.title, next: next?.title }).catch(() => {});
    if (!next || navigator.connection?.saveData) return;
    await new Promise((ok) => setTimeout(ok, 4000));
    if (!signal.aborted) keep.fetched(next).catch(() => {});
  }
  close() {
    this.turn?.abort(new Error('closed'));
    this.turn = null;
    this.player?.close();
    this.player = null;
  }
}
