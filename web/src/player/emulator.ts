// Everything the page asks of the emulator and of the stores goes through here, so that only this
// file changes when they do.
import * as sources from '../emulator/games/sources.ts';
import { isFolderSource, isPlayedGame, toStoredGame } from '../emulator/games/game.ts';
import type {
  CatalogSource,
  FolderSource,
  Game,
  StoredGame,
  CatalogGame,
  AddedFilesSource,
  PendingGame,
  PlayedGame,
  Source,
} from '../emulator/games/game.ts';
import * as folder from '../emulator/games/folder.ts';
import * as mine from '../emulator/games/added-files.ts';
import { Catalog, isCatalogIndex, isOutdatedCatalog } from '../emulator/games/catalog.ts';
import type { GameSequence } from '../emulator/games/catalog.ts';
import { editionFor, languageChoices, preferredLanguage } from '../emulator/games/game-languages.ts';
import type { LanguageChoice } from '../emulator/games/game-languages.ts';
import { slugInitial, slugify, titleFromPath } from '../emulator/games/game-addresses.ts';
import * as finder from '../emulator/discovery/preview-finder.ts';
import * as keep from '../emulator/games/download-cache.ts';
import * as store from '../emulator/storage/database.ts';
import * as keys from '../emulator/player/keys.ts';
import * as conf from './settings.ts';
import { probeJar } from '../emulator/machine/machine.ts';
import { emulatorReady, buildId } from '../emulator/machine/core-file.ts';
import { AppError, errorKind, errorMessage } from '../shared/errors.ts';
import { fetchSiteJson } from '../shared/site-files.ts';
import type { ErrorKind } from '../shared/errors.ts';
import { parseSize } from '../emulator/discovery/phone-screen-sizes.ts';
import { screenSizeFor } from '../emulator/discovery/screen-size-check.ts';
import { isArrayBuffer } from '../shared/guards.ts';
import type { Screenshot } from '../emulator/messages.ts';
import type { Turn } from '../emulator/player/rotation.ts';
import { Player, screenshotToCanvas as frame } from '../emulator/player/player.ts';
import { getSpeaker, isSilencedByBrowser, onSpeakerChange, setVolume } from '../emulator/player/speaker.ts';
import { PhoneScreens } from '../emulator/player/phone-screens.ts';
import { Gamepads } from '../emulator/player/gamepads.ts';
import { Showcase } from '../emulator/discovery/showcase.ts';
import type { ShowcaseGame } from '../emulator/discovery/showcase.ts';
import { sleep } from '../shared/elements.ts';
import { TOP } from './address.ts';
import type { Asked } from './address.ts';

export { link, asked, PLAY } from './address.ts';
export {
  Player,
  PhoneScreens as Screens,
  Gamepads as Pads,
  frame,
  setVolume as volume,
  getSpeaker as sound,
  isSilencedByBrowser as hushed,
  onSpeakerChange as heard,
  store,
  keep,
  folder,
  keys,
  conf,
  probeJar as probe,
};
export type {
  Asked,
  Game,
  StoredGame as Kept,
  ErrorKind as Kind,
  CatalogGame as ListGame,
  PendingGame as Pending,
  PlayedGame as Seen,
  GameSequence as Shelf,
  Source,
};
export const attrs = sources.readAttributes;
export { preferredLanguage as tongue, emulatorReady as ready, buildId, isOutdatedCatalog as isOld };

// ---------------------------------------------------------------- the games and where they come from
const MINE: AddedFilesSource = { kind: 'mine', id: 'mine', name: 'Added files', fixed: true };
export const order = (g: { title: string }): string => g.title.replace(/^the /i, '');
export const initial = (g: { title: string }): string => slugInitial(slugify(g.title));
const byName = new Intl.Collator('en', { numeric: true, sensitivity: 'base' }).compare;
export const sort = <G extends { title: string }>(games: G[]): G[] =>
  games
    .map((g) => ({ g, by: order(g) }))
    .sort((a, b) => byName(a.by, b.by))
    .map(({ g }) => g);

/** The list the site comes with. What it needs from the start is in the page, or in a file the page names (src/list.ts). */
const LIST = document.getElementById('list');
const written = (): unknown => JSON.parse(LIST?.textContent ?? 'null');
async function start() {
  if (LIST instanceof HTMLLinkElement) return fetchSiteJson(LIST.href, isCatalogIndex);
  const v = written();
  if (!isCatalogIndex(v)) throw new AppError('site-file-missing', 'the list in the page is not what was expected');
  return v;
}
const index = await start();
const FIXED: CatalogSource = { kind: 'catalog', id: 'archive', name: 'Internet Archive', fixed: true };
export const list = new Catalog(index, new URL('catalog/', TOP), FIXED);
/** Folders the visitor added. Older versions kept addresses here too; those are not read any more. */
const isList = (v: unknown): v is unknown[] => Array.isArray(v);
const added = async (): Promise<FolderSource[]> =>
  ((await store.get('kv', 'sources', isList).catch(() => null)) ?? []).filter(isFolderSource);
/** The places games come from: the site's list, added files, and the visitor's folders. */
export const places = async (): Promise<Source[]> => [FIXED, MINE, ...(await added())];
/**
 * The languages a game of the list can be had in, as `languages` of catalog.ts has them, and which it is in `now`. None for
 * the visitor's own, for one that is there in one language only, and without a connection where its page of the list is not here.
 */
export interface Spoken extends LanguageChoice {
  now: boolean;
  game: CatalogGame;
}
export async function speech(g: Game): Promise<Spoken[]> {
  if (g.source.kind !== 'catalog') return [];
  const had = isWhole(g) ? g : await list.findBySlug(g.slug).catch(() => null);
  if (!had) return [];
  const all = languageChoices(had.whole);
  const here = all.filter((o) => o.file === g.file);
  const now = here.find((o) => o.languages.includes(preferredLanguage(g.slug))) ?? here[0];
  return all.length > 1 ? all.map((o) => ({ ...o, now: o === now, game: had })) : [];
}
const isWhole = (g: Game): g is CatalogGame => !!g.whole && !!g.slug && g.position !== undefined;
/** The game as it will be in a language of `speech`: the one it is now, or another file. */
export const inLanguage = ({ game, language }: Spoken): Game & { slug: string } => {
  const e = editionFor({ ...game.whole, slug: game.slug }, language);
  return { ...e, id: `${FIXED.id}/${e.file}`, position: game.position, source: game.source };
};
/** From now on the game is in this language, wherever it is opened from. */
export const speak = ({ game, language }: Spoken): CatalogGame => list.setLanguage(game, language);
/** How a game has to be turned to stand upright (js/turn.ts). What is kept of it here may be older than the list. */
export async function turnOf(g: Game): Promise<Turn> {
  const now = g.source.kind === 'catalog' ? await list.findBySlug(g.slug).catch(() => undefined) : undefined;
  return (now?.file === g.file ? now : g).turn ?? '';
}
/** What the phone tells a game of its language, if the visitor chose another than the browser's. */
export const told = (g: Game): string | undefined => {
  const l = g.slug && preferredLanguage(g.slug);
  return l && l !== preferredLanguage() ? l : undefined;
};
/** Every game of one place; a place that cannot be read answers an empty list and why. */
export interface Answered {
  games: GameSequence | Game[];
  error?: string;
  /** The browser wants a click before it lets the folder be read. */
  ask?: boolean;
}
export async function gamesOf(place: Source): Promise<Answered> {
  if (place.kind === 'catalog') return { games: list };
  try {
    return { games: await sources.listGames(place) };
  } catch (e) {
    return { games: [], error: errorMessage(e), ask: e instanceof folder.FolderPermissionError };
  }
}
/** The ten well-known games that are known to reach real play. They are in the list too, under the same `id`; one that is not on it now is left out. */
export const showcase = (): Promise<Game[]> =>
  Showcase.loadGames().then(
    (all) => all.flatMap((g, i) => popular(g, index.popular[i])),
    () => [],
  );
function popular(g: Exclude<ShowcaseGame, { own: true }>, at: (typeof index.popular)[number] | undefined): Game[] {
  const [nth, slug, other] = at ?? [];
  if (!slug) return [];
  const { opening, digits, source, id, ...line } = g;
  const e = editionFor({ ...line, in: other ?? undefined, slug });
  return [{ ...e, opening, digits, source, id: e.file === g.file ? id : `${FIXED.id}/${e.file}`, position: nth }];
}
export async function addFolder(place: Omit<FolderSource, 'id'>): Promise<FolderSource> {
  const made: FolderSource = { ...place, id: 's' + Date.now().toString(36) };
  await store.put('kv', 'sources', [...(await added()), made]);
  return made;
}
export async function dropFolder(id: string): Promise<void> {
  await store.put(
    'kv',
    'sources',
    (await added()).filter((p) => p.id !== id),
  );
}

/** The game that an address names: one of the visitor's `own` games, or of the list. An address can only choose from what is here; it cannot bring anything. */
export const named = async ({ slug, id }: Asked, own: Game[]): Promise<Game | undefined> =>
  slug ? list.findBySlug(slug) : own.find((g) => g.id === id);

/** Looks at files before anything is kept of them: which are no JAR at all, and which were never here. */
export async function look(files: File[]): Promise<{ bad: File[]; fresh: File[] }> {
  const bad: File[] = [];
  const fresh: File[] = [];
  for (const f of files.filter((one) => /\.jar$/i.test(one.name))) {
    const b = await f.arrayBuffer();
    const [p, k] = new Uint8Array(b, 0, Math.min(2, b.byteLength));
    if (p !== 0x50 || k !== 0x4b) bad.push(f);
    else if (!(await mine.wasAdded(b))) fresh.push(f);
  }
  return { bad, fresh };
}
/** A JAR somebody brought. `empty`: it says nothing at all of itself. */
export interface Brought {
  file: File;
  jar: ArrayBuffer;
  title: string;
  maker?: string;
  attrs?: string;
  empty?: boolean;
}
/** What each JAR among the files says of itself, with the .jad that belongs to it. */
export async function read(files: File[]): Promise<Brought[]> {
  await emulatorReady();
  const jads = files.filter((f) => /\.jad$/i.test(f.name));
  const jars = files.filter((f) => /\.jar$/i.test(f.name));
  const stem = (f: File) => f.name.toLowerCase().slice(0, -4);
  const out: Brought[] = [];
  for (const f of jars) {
    const jar = await f.arrayBuffer();
    let facts: Pick<Brought, 'title' | 'maker' | 'attrs'> = { title: titleFromPath(f.name) };
    let empty = true;
    try {
      const p = probeJar(jar);
      const get = (k: string) => new RegExp(`^${k}:\\s*(.+)$`, 'mi').exec(p.manifest)?.[1]?.trim();
      empty = !p.manifest.trim();
      const title = get('MIDlet-Name');
      facts = {
        title: title && !/\w\.(ru|com|net|org|ua|cn)\b/i.test(title) ? title : facts.title,
        maker: get('MIDlet-Vendor'),
      };
    } catch {
      /* the file name will do */
    }
    const jad = jads.find((j) => stem(j) === stem(f)) ?? (jars.length === 1 && jads.length === 1 ? jads[0] : null);
    if (jad) facts.attrs = await jad.text();
    out.push({ file: f, jar, ...facts, ...(empty && !jad && { empty }) });
  }
  return out;
}
/** Copies games as `read` gives them into this browser and answers the ids of their entries. `sizes` has the screen of those that are new. */
export async function addGames(games: Brought[], sizes: Map<Brought, string>): Promise<string[]> {
  const out: string[] = [];
  for (const g of games) {
    const { jar, title, maker, attrs: paper } = g;
    const had = await mine.findAddedFile(jar);
    const screen = sizes.get(g) ?? (had?.sized ? had.screen : undefined);
    const facts = { title, maker, attrs: paper, ...(screen && { screen, sized: true }) };
    out.push('mine/' + (await mine.addFile(jar, facts)));
  }
  return out;
}
/** What is kept of a game beside its file. */
export const record = toStoredGame;
const played = async (): Promise<PlayedGame[]> =>
  (await store.getByPrefix('games', 'seen/', isPlayedGame).catch(() => [])).map(([, g]) => g);
/** Games played here, newest first, with the picture of where they were left. One of which it is not known what file it was cannot be opened and is not offered; its saves stay. */
export const recent = async (): Promise<PlayedGame[]> =>
  once((await played()).filter((g) => g.source.kind !== 'catalog' || g.sum).sort((a, b) => b.last - a.last));
/** A game played in two languages is there twice, by two files. It is shown once, as the first of them. */
const once = <G extends StoredGame>(games: G[]): G[] => {
  const seen = new Set<string | undefined>();
  return games.filter((g) => {
    if (g.source.kind !== 'catalog') return true;
    const first = !seen.has(g.slug);
    seen.add(g.slug);
    return first;
  });
};
/** The list may have a game under another name or from another place than when it was played here. If it is the very same file, it goes on with its saves. */
export async function claim(g: Game): Promise<void> {
  if (g.source.kind !== 'catalog' || (await store.getUnchecked('games', 'seen/' + g.id))) return;
  const from = (await played()).find((x) => x.source.kind === 'catalog' && x.sum === g.sum && x.id !== g.id);
  // One that is on the list itself goes its own way. Without a connection there is no telling.
  if (
    from &&
    (await list.findBySlug(from.slug).then(
      (x) => x?.id !== from.id,
      () => false,
    ))
  )
    await moved(from, g);
}
const anything = (_v: unknown): _v is unknown => true;
/** Gives what is kept of the game `from` to the entry `to`, What `to` has already stays, and so does the older copy then. */
async function moved(from: PlayedGame, to: Game) {
  for (const [table, front] of [
    ['saves', ''],
    ['kv', 'settings/'],
  ] as const) {
    const v = await store.getUnchecked(table, front + from.id);
    if (v === undefined || (await store.getUnchecked(table, front + to.id)) !== undefined) continue;
    await store.put(table, front + to.id, v);
    await store.remove(table, front + from.id);
  }
  for (const [k, s] of await store.getByPrefix('states', from.id + '/', anything)) {
    await store.put('states', to.id + k.slice(from.id.length), s);
    await store.remove('states', k);
  }
  const had = await store.get('games', 'seen/' + to.id, isPlayedGame);
  const late = had && had.last > from.last ? had : from;
  const now = { ...late, ...record(to), secs: (had?.secs ?? 0) + (from.secs ?? 0) };
  await store.put('games', 'seen/' + to.id, now);
  await store.remove('games', 'seen/' + from.id);
  const jar = await store.get('jars', from.id, isArrayBuffer); // the very same file, so it need not come again
  if (jar && !(await store.getUnchecked('jars', to.id))) await keep.jarCache.write(to.id, jar, true, record(to));
  await keep.jarCache.drop(from.id);
}

/** The games of the list that are kept here, as far as it is known what they are. */
export async function downloaded(): Promise<(StoredGame | PlayedGame)[]> {
  const [all, before] = await Promise.all([keep.jarCache.list().catch(() => []), played()]);
  const was = new Map(before.map((g) => [g.id, g]));
  const last = (g: StoredGame) => was.get(g.id)?.last ?? 0;
  return once(
    all
      .map(([id, m]) => m.of ?? was.get(id))
      .filter((g) => g !== undefined)
      .filter((g) => g.sum)
      .sort((a, b) => last(b) - last(a)),
  );
}

// ---------------------------------------------------------------- one game
/**
 * A game as any source would give it. The hand-written notes of the landing page's games (which
 * keys reach play, which use the digits) belong to that page; this one treats every game the same.
 * A machine-made note of the list, `still`, may be the finder's first try.
 */
const bare = ({ still, opening: _o, digits: _d, ...g }: Game): Game => ({ ...g, still: still || undefined });
/** A picture of the game's best moment, found by the finder and kept: a Blob, or null when it has none. Whoever saves data sees those that are here. */
export const picture = async (g: Game, signal?: AbortSignal): Promise<Blob | null | undefined> =>
  navigator.connection?.saveData ? known(g) : finder.findPreview(bare(g), { signal }).then((n) => n.png ?? null);
/** What is kept already, without fetching: a Blob, null (none) or undefined (not known yet). */
export const known = (g: Game): Promise<Blob | null | undefined> =>
  finder.storedPreview(bare(g)).then(
    (n) => (n === undefined ? undefined : (n.png ?? null)),
    () => undefined,
  );
/** The JAR to play, from this browser or from its source, telling `on` how much has come. */
export const jar = (g: Game, on?: (part: number) => void): Promise<ArrayBuffer> =>
  keep.fetchGame(g, { played: true, onProgress: on });
/** The screen a game was made for, as `240x320`: from the list, from when it was added, or asked of the game now. */
export const size = screenSizeFor;

/** How much of a picture changed between two frames, from 0 to 1. */
function change(a: Screenshot | undefined, b: Screenshot | undefined) {
  if (!a || !b || a.pixels.length !== b.pixels.length) return 1;
  const x = new Uint32Array(a.pixels.buffer, a.pixels.byteOffset, a.pixels.length >> 2);
  const y = new Uint32Array(b.pixels.buffer, b.pixels.byteOffset, b.pixels.length >> 2);
  let n = 0;
  for (let i = 0; i < x.length; i += 3) if (x[i] !== y[i]) n++;
  return n / (x.length / 3);
}
/** Whether a frame has something to look at: not nearly black, not one colour. */
function bright({ pixels: px }: Screenshot) {
  let sum = 0;
  let n = 0;
  const seen = new Set<number>();
  for (let i = 0; i < px.length; i += 4 * 13) {
    const [b = 0, g = 0, r = 0] = px.subarray(i, i + 3);
    sum += r * 0.3 + g * 0.59 + b * 0.11;
    n++;
    if (seen.size < 8) seen.add(b | (g << 8) | (r << 16));
  }
  return sum / n > 40 && seen.size > 3;
}
/** Waits until the game has drawn a frame worth showing, or `limit` ms for games that really start dark. */
export async function shown(p: Player, limit = 3000): Promise<boolean> {
  const end = performance.now() + limit;
  while (performance.now() < end) {
    const s = await Promise.race([p.request('screenshot'), sleep(400)]);
    if (s && bright(s)) return true;
    await sleep(80);
  }
  return false;
}
/**
 * Runs the game in focus on its sign, without sound. `tell(state, part)` hears fetching, starting,
 * playing, still (the sign keeps its picture) and failed. Every game is treated alike: the
 * finder's note for it says where its best moment is and which presses lead there; the game is
 * brought there out of sight and goes on running from there, if that moment is play or a moving
 * intro and it keeps moving. A title stays a picture.
 */
export type Stage = 'fetching' | 'starting' | 'playing' | 'still' | 'failed';
export interface Live {
  close(): void;
  readonly player: Player | null;
}
export function live(g: Game, holder: Element, tell: (state: Stage, part?: number, why?: ErrorKind) => void): Live {
  const turn = new AbortController();
  const { signal } = turn;
  let player: Player | null = null;
  void (async () => {
    try {
      if (navigator.connection?.saveData) {
        tell('still');
        return;
      }
      tell('fetching', 0);
      const data = await keep.fetchGame(g, {
        onProgress: (part) => {
          if (!signal.aborted) tell('fetching', part);
        },
      });
      signal.throwIfAborted();
      // Switching on starts as soon as the game is here: the emulator may take a while to arrive.
      tell('starting', 0);
      await emulatorReady();
      signal.throwIfAborted();
      const a = await attrs(g);
      const [width, height] = parseSize(await size(g, data, a)) ?? [240, 320];
      const note = await finder.findPreview(bare(g), { signal, jar: data });
      signal.throwIfAborted();
      if (note.kind !== 'play' && note.kind !== 'moving') {
        tell('still');
        return;
      }
      player = new Player(holder, {
        jar: data,
        attrs: a,
        width,
        height,
        silent: true,
        abilities: 0,
        upscaler: 'crisp',
        turn: g.turn,
        opening: { keys: note.keys, until: note.until ?? 0 },
      });
      const p = player;
      p.on(
        'detailedPicture',
        () => {
          p.hasDetailedPicture = true;
        },
        { once: true },
      );
      p.on('opening', ({ progress: part }) => {
        if (!signal.aborted) tell('starting', part);
      });
      p.on('state', (s) => {
        if ((s.fault || s.hasEnded) && !signal.aborted) tell('failed', 0, s.errorKind);
      }); // also once it plays
      await new Promise<unknown>((ok, no) => {
        p.on('detailedPicture', ok, { once: true });
        setTimeout(() => no(new Error('slow')), 30000);
        signal.addEventListener('abort', () => no(signal.reason));
        p.on('state', (s) => {
          if (s.fault || s.hasEnded) no(new AppError(s.errorKind ?? 'game-error', s.fault));
        });
      });
      // The picture stays until the game has drawn something brighter than its first, black frames.
      await shown(p);
      if (signal.aborted) return;
      // A menu stands still; play moves. Look at a few frames before showing it.
      let moving = 0;
      let last = await p.request('screenshot');
      for (let i = 0; i < 5; i++) {
        await sleep(320);
        if (signal.aborted) return;
        const now = await p.request('screenshot');
        if (change(last, now) > 0.04) moving++;
        last = now;
      }
      if (moving >= 3) tell('playing', 1);
      else {
        tell('still');
        void p.close();
        player = null;
      }
    } catch (e) {
      if (!signal.aborted) void player?.close();
      player = null;
      tell(errorMessage(e) === 'slow' ? 'still' : 'failed', 0, errorKind(e));
    }
  })();
  return {
    close() {
      turn.abort();
      void player?.close();
      player = null;
    },
    get player() {
      return player;
    },
  };
}
