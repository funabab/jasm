import { AppError, errorKind, errorMessage } from '../../shared/errors.ts';
import type { ErrorKind } from '../../shared/errors.ts';
import { Emitter } from '../../shared/events.ts';
import { isBoolean, isNumber, isString, listOf, recordOf } from '../../shared/guards.ts';
import { fetchSiteFile, fetchSiteJson } from '../../shared/site-files.ts';
import { fetchGame } from '../games/download-cache.ts';
import { isAttributes } from '../games/game.ts';
import type { CatalogSource, Game } from '../games/game.ts';
import { formatAttributes } from '../games/sources.ts';
import { Player } from '../player/player.ts';
import type { PlayerOptions } from '../player/player.ts';
import * as store from '../storage/database.ts';
import type { Opening } from './game-opening.ts';
import { DEFAULT_SCREEN, parseSize } from './phone-screen-sizes.ts';

interface ShowcaseEntry {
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
type ArchiveGame = ShowcaseEntry & Pick<Game, 'id'> & { source: CatalogSource; own?: undefined };
type BundledGame = Omit<ShowcaseEntry, 'file' | 'sum'> & { own: true };
export type ShowcaseGame = ArchiveGame | BundledGame;

export interface ShowcasePhase {
  name: 'fetching' | 'starting' | 'playing' | 'failed' | 'broken';
  game: ShowcaseGame | null;
  progress?: number;
  error?: string;
  kind?: ErrorKind;
}

const ARCHIVE: CatalogSource = {
  kind: 'catalog',
  id: 'archive',
  name: 'Internet Archive',
  base: 'https://archive.org/download/1000_J2ME_Games_Pack/1000JavaGames.zip/',
  fixed: true,
};
const RED_ROUTE: BundledGame = {
  title: 'Red Route',
  maker: 'JASM',
  size: 82558,
  screen: '240x320',
  own: true,
};
const MAX_ARCHIVE_ATTEMPTS = 2;
const ARCHIVE_SILENCE_LIMIT_MS = 8000;
const START_TIMEOUT_MS = 40000;
const FETCH_ANNOUNCEMENT_DELAY_MS = 60;
const PREFETCH_DELAY_MS = 4000;
const LAST_VISIT_KEY = 'showcase';

const isOpening = recordOf<Opening>(
  { until: isNumber },
  { keys: isString, again: isString, span: isNumber, rounds: isNumber },
);
const isShowcaseList = listOf(
  recordOf<ShowcaseEntry>(
    { title: isString, file: isString, screen: isString, size: isNumber, sum: isString },
    { maker: isString, digits: isBoolean, opening: isOpening, attrs: isAttributes },
  ),
);
const isLastVisit = recordOf<{ shown?: string; next?: string }>({}, { shown: isString, next: isString });

const fetchJar = (game: ShowcaseGame, onProgress: (part: number) => void): Promise<ArrayBuffer> =>
  game.own
    ? fetchSiteFile(new URL('../../../demo/red-route.jar', import.meta.url)).then((response) => response.arrayBuffer())
    : fetchGame(game, { onProgress });

const inRandomOrder = <T>(items: T[]): T[] => [...items].sort(() => Math.random() - 0.5);

export class Showcase extends Emitter<{ phase: ShowcasePhase; taken: undefined }> {
  private static gamesRequest: Promise<ArchiveGame[]> | null = null;
  player: Player | null = null;
  game: ShowcaseGame | null = null;
  phase: ShowcasePhase['name'] | '' = '';
  private readonly holder: Element;
  private readonly playerOptions: Partial<PlayerOptions>;
  private aborter: AbortController | null = null;

  constructor(holder: Element, playerOptions: Partial<PlayerOptions> = {}) {
    super();
    this.holder = holder;
    this.playerOptions = { silent: true, ...playerOptions };
  }

  static loadGames(): Promise<ArchiveGame[]> {
    const listUrl = new URL('../../../catalog/showcase.json', import.meta.url);
    return (Showcase.gamesRequest ??= fetchSiteJson(listUrl, isShowcaseList)
      .then((entries) => entries.map((entry) => ({ ...entry, id: `${ARCHIVE.id}/${entry.file}`, source: ARCHIVE })))
      .catch((e: unknown) => {
        Showcase.gamesRequest = null;
        throw e;
      }));
  }

  async open(wantedGame?: ShowcaseGame): Promise<void> {
    this.close();
    const { signal } = (this.aborter = new AbortController());
    const games = await Showcase.loadGames().catch(() => []);
    const lastVisit = (await store.get('kv', LAST_VISIT_KEY, isLastVisit).catch(() => null)) ?? {};
    if (signal.aborted) return;
    const prefetched = games.find((game) => game.title === lastVisit.next && game.title !== lastVisit.shown);
    const others = inRandomOrder(games.filter((game) => game.title !== lastVisit.shown && game !== prefetched));
    const mayReachArchive = navigator.onLine || !!prefetched;
    const archiveGames = mayReachArchive ? [...(prefetched ? [prefetched] : []), ...others] : [];
    const candidates: ShowcaseGame[] = [
      ...(wantedGame ? [wantedGame] : []),
      ...archiveGames.filter((game) => game !== wantedGame).slice(0, MAX_ARCHIVE_ATTEMPTS - (wantedGame ? 1 : 0)),
      RED_ROUTE,
    ];
    let isArchiveUnreachable = false;
    for (const game of candidates) {
      if (isArchiveUnreachable && game !== RED_ROUTE) continue;
      this.game = game;
      try {
        await this.start(game, signal);
        void this.prefetchNextVisit(games, game, signal);
        return;
      } catch (e) {
        if (signal.aborted) return;
        this.closePlayer();
        const kind = errorKind(e);
        isArchiveUnreachable = kind === 'archive-unavailable' || kind === 'offline';
        this.enterPhase(game === RED_ROUTE ? 'broken' : 'failed', { error: errorMessage(e), kind });
      }
    }
  }

  close(): void {
    this.aborter?.abort(new Error('closed'));
    this.aborter = null;
    this.closePlayer();
  }

  private closePlayer(): void {
    void this.player?.close();
    this.player = null;
  }

  private enterPhase(name: ShowcasePhase['name'], details: Omit<ShowcasePhase, 'name' | 'game'> = {}): void {
    this.phase = name;
    this.emit('phase', { name, game: this.game, ...details });
  }

  private async start(game: ShowcaseGame, signal: AbortSignal): Promise<void> {
    const jar = await this.fetchWithProgress(game, signal);
    signal.throwIfAborted();
    this.enterPhase('starting', { progress: 0 });
    await this.playOpening(game, jar, signal);
  }

  private async fetchWithProgress(game: ShowcaseGame, signal: AbortSignal): Promise<ArrayBuffer> {
    const announce = (progress: number) => {
      if (!signal.aborted) this.enterPhase('fetching', { progress });
    };
    const announcement = setTimeout(() => announce(0), FETCH_ANNOUNCEMENT_DELAY_MS);
    let silenceTimer: ReturnType<typeof setTimeout> | undefined;
    const archiveSilence = new Promise<never>((_, reject) => {
      if (game.own) return;
      silenceTimer = setTimeout(
        () => reject(new AppError('archive-unavailable', 'Nothing came.')),
        ARCHIVE_SILENCE_LIMIT_MS,
      );
    });
    const jar = fetchJar(game, (progress) => {
      clearTimeout(silenceTimer);
      announce(progress);
    });
    try {
      return await Promise.race([jar, archiveSilence]);
    } finally {
      clearTimeout(announcement);
      clearTimeout(silenceTimer);
    }
  }

  private playOpening(game: ShowcaseGame, jar: ArrayBuffer, signal: AbortSignal): Promise<void> {
    const [width, height] = parseSize(game.screen) ?? DEFAULT_SCREEN;
    return new Promise((resolve, reject) => {
      const player = new Player(this.holder, {
        abilities: 0,
        ...this.playerOptions,
        jar,
        attrs: formatAttributes(game.attrs ?? {}),
        width,
        height,
        opening: game.opening,
        arrowsAsDigits: game.digits,
      });
      this.player = player;
      const startTimeout = setTimeout(() => reject(new Error('It did not start.')), START_TIMEOUT_MS);
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(startTimeout);
          reject(signal.reason);
        },
        { once: true },
      );
      player.on('opening', ({ progress }) => this.enterPhase('starting', { progress }));
      player.on('detailedPicture', () => {
        clearTimeout(startTimeout);
        if (signal.aborted) return;
        this.enterPhase('playing');
        resolve();
      });
      player.on('takenOver', () => this.emit('taken', undefined));
      player.on('state', ({ fault, hasEnded, errorKind: kind }) => {
        if (!fault && !hasEnded) return;
        clearTimeout(startTimeout);
        reject(new AppError(kind ?? 'game-error', fault || 'The game ended.'));
        const wasLeftByItsOwnMenu = this.phase === 'playing' && !signal.aborted;
        if (wasLeftByItsOwnMenu) void this.open();
      });
    });
  }

  private async prefetchNextVisit(games: ArchiveGame[], shown: ShowcaseGame, signal: AbortSignal): Promise<void> {
    const others = games.filter((game) => game !== shown && game.title !== shown.title);
    const next = others[Math.floor(Math.random() * others.length)];
    await store.put('kv', LAST_VISIT_KEY, { shown: shown.title, next: next?.title }).catch(() => {});
    if (!next || navigator.connection?.saveData) return;
    await new Promise((resolve) => setTimeout(resolve, PREFETCH_DELAY_MS));
    if (!signal.aborted) fetchGame(next).catch(() => {});
  }
}
