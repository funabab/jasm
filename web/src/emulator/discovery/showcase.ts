// A well-known game picked at random and already in play, for the landing page.
//
//   const s = new Showcase(holder, { look: 'scalefx' });
//   s.on('phase', (at) => …);   s.open();
//
// The phases, in `at.name` with the game in `at.game`:
//   fetching  its JAR is on the way from the Internet Archive; `part` runs from 0 to 1
//   starting  it is taken through its menus out of sight; `part` again
//   playing   there is a picture, and it plays by itself until a key is pressed (event `taken`)
//   failed    it could not be had. The next one is tried by itself, and Red Route, which is part
//             of the site, comes last, so that this ends in `playing` whenever the emulator runs.
//   broken    not even that: `error` says why, `kind` as in trouble.ts
// While one plays, the next visit's game is fetched, so that it starts at once.
import * as store from '../storage/database.ts';
import * as keep from '../games/download-cache.ts';
import { Player } from '../player/player.ts';
import type { Play } from '../player/player.ts';
import type { Opening } from './game-opening.ts';
import { Trouble, part, json, kindOf, textOf } from '../../shared/errors.ts';
import type { Kind } from '../../shared/errors.ts';
import { Teller } from '../../shared/events.ts';
import { isFlag, isNumber, isText, listOf, recordOf } from '../../shared/guards.ts';
import { isAttrs } from '../games/game.ts';
import type { CatalogSource, Game } from '../games/game.ts';
import { pair } from './screen-size-check.ts';

/** A game whose way into play somebody wrote down (catalog/showcase.json). */
interface Famous {
  title: string;
  maker?: string;
  file: string;
  size: number;
  sum: string;
  screen: string;
  attrs?: Record<string, string>;
  opening?: Opening;
  digits?: boolean;
}
/** One that can be shown: of the list, or Red Route, which is the site's own. */
export type ShowGame = (Famous & Pick<Game, 'id'> & { source: CatalogSource; own?: undefined }) | typeof OWN;
export interface Phase {
  name: 'fetching' | 'starting' | 'playing' | 'failed' | 'broken';
  game: ShowGame | null;
  part?: number;
  error?: string;
  kind?: Kind;
}

const SOURCE: CatalogSource = {
  kind: 'catalog',
  id: 'archive',
  name: 'Internet Archive',
  base: 'https://archive.org/download/1000_J2ME_Games_Pack/1000JavaGames.zip/',
  fixed: true,
};
const OWN: Omit<Famous, 'file' | 'sum'> & { own: true } = {
  title: 'Red Route',
  maker: 'JASM',
  size: 82558,
  screen: '240x320',
  own: true,
};
const TRIES = 2; // games tried before Red Route
const SILENT = 8000; // how long the Archive may send nothing before Red Route is shown instead
const isOpening = recordOf<Opening>(
  { until: isNumber },
  { keys: isText, again: isText, span: isNumber, rounds: isNumber },
);
const isGames = listOf(
  recordOf<Famous>(
    { title: isText, file: isText, screen: isText, size: isNumber, sum: isText },
    {
      maker: isText,
      digits: isFlag,
      opening: isOpening,
      attrs: isAttrs,
    },
  ),
);
const isLast = recordOf<{ shown?: string; next?: string }>({}, { shown: isText, next: isText });
const open = (g: ShowGame, on: (part: number) => void) =>
  g.own
    ? part(new URL('../../../demo/red-route.jar', import.meta.url)).then((r) => r.arrayBuffer())
    : keep.fetched(g, { on });

export class Showcase extends Teller<{ phase: Phase; taken: undefined }> {
  private static games: Promise<Exclude<ShowGame, typeof OWN>[]> | null = null;
  player: Player | null = null;
  game: ShowGame | null = null;
  phase: Phase['name'] | '' = '';
  private readonly holder: Element;
  private readonly options: Partial<Play>;
  private turn: AbortController | null = null;
  /** `options` go to the Player: `look`, `silent` (true unless given). */
  constructor(holder: Element, options: Partial<Play> = {}) {
    super();
    this.holder = holder;
    this.options = { silent: true, ...options };
  }
  /** All the games there are to pick from, under the names the library's list gives them, so that a game got here is there too. */
  static list(): Promise<Exclude<ShowGame, typeof OWN>[]> {
    return (Showcase.games ??= json(new URL('../../../catalog/showcase.json', import.meta.url), isGames)
      .then((all) => all.map((g) => ({ ...g, id: 'archive/' + g.file, source: SOURCE })))
      .catch((e: unknown) => {
        Showcase.games = null;
        throw e;
      }));
  }
  private now(name: Phase['name'], more: Omit<Phase, 'name' | 'game'> = {}) {
    this.phase = name;
    this.tell('phase', { name, game: this.game, ...more });
  }

  /** Opens `game`, or one at random. Opening another one ends the last. */
  async open(game?: ShowGame): Promise<void> {
    this.close();
    const { signal } = (this.turn = new AbortController());
    const games = await Showcase.list().catch(() => []);
    const last = (await store.get('kv', 'showcase', isLast).catch(() => null)) ?? {};
    if (signal.aborted) return;
    const rest = games.filter((g) => g.title !== last.shown).sort(() => Math.random() - 0.5);
    const next = rest.findIndex((g) => g.title === last.next); // the one fetched on the last visit
    if (next > 0) rest.unshift(...rest.splice(next, 1));
    const line: ShowGame[] = [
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
        void this.after(games, g, signal);
        return;
      } catch (e) {
        if (signal.aborted) return;
        void this.player?.close();
        this.player = null;
        const kind = kindOf(e);
        away = kind === 'away' || kind === 'offline';
        this.now(g === OWN ? 'broken' : 'failed', { error: textOf(e), kind });
      }
    }
  }
  private async try(g: ShowGame, signal: AbortSignal): Promise<void> {
    // A game that is here already comes at once and is not said to be fetched.
    const wait = setTimeout(() => {
      if (!signal.aborted) this.now('fetching', { part: 0 });
    }, 60);
    let late: ReturnType<typeof setTimeout> | undefined;
    const jar = await Promise.race([
      open(g, (share) => {
        clearTimeout(late);
        if (!signal.aborted) this.now('fetching', { part: share });
      }),
      new Promise<never>((_, no) => {
        if (!g.own) late = setTimeout(() => no(new Trouble('away', 'Nothing came.')), SILENT);
      }),
    ]).finally(() => {
      clearTimeout(wait);
      clearTimeout(late);
    });
    signal.throwIfAborted();
    this.now('starting', { part: 0 });
    const [width, height] = pair(g.screen) ?? [240, 320];
    const attrs = Object.entries(g.attrs ?? {})
      .map(([k, v]) => `${k}: ${v}\n`)
      .join('');
    await new Promise<void>((ok, no) => {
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
      p.on('opening', ({ part: share }) => this.now('starting', { part: share }));
      p.on('lively', () => {
        clearTimeout(end);
        if (!signal.aborted) {
          this.now('playing');
          ok();
        }
      });
      p.on('taken', () => this.tell('taken', undefined));
      p.on('state', (s) => {
        if (!s.fault && !s.ended) return;
        clearTimeout(end);
        no(new Trouble(s.kind ?? 'game', s.fault || 'The game ended.'));
        if (this.phase === 'playing' && !signal.aborted) void this.open(); // left by its own menu: another one
      });
    });
  }
  /** Fetches the next visit's game, unless the visitor's connection is paid for by the byte. */
  private async after(games: Exclude<ShowGame, typeof OWN>[], g: ShowGame, signal: AbortSignal): Promise<void> {
    const others = games.filter((x) => x !== g && x.title !== g.title);
    const next = others[Math.floor(Math.random() * others.length)];
    await store.put('kv', 'showcase', { shown: g.title, next: next?.title }).catch(() => {});
    if (!next || navigator.connection?.saveData) return;
    await new Promise((ok) => setTimeout(ok, 4000));
    if (!signal.aborted) keep.fetched(next).catch(() => {});
  }
  close(): void {
    this.turn?.abort(new Error('closed'));
    this.turn = null;
    void this.player?.close();
    this.player = null;
  }
}
