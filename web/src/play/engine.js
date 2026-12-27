// Everything the page asks of the emulator and of the stores goes through here, so that only this
// file changes when they do.
import * as sources from '../../js/sources/index.js';
import * as folder from '../../js/sources/folder.js';
import * as mine from '../../js/sources/mine.js';
import { List, isIndex, edition, languages, tongue } from '../../js/sources/catalog.js';
import { fromFile, letter, plain } from '../../js/sources/names.js';
import * as finder from '../../js/finder.js';
import * as keep from '../../js/keep.js';
import * as store from '../../js/store.js';
import * as keys from '../../js/keys.js';
import * as conf from './config.js';
import { probe } from '../../js/core.js';
import { ready, buildId } from '../../js/wasm.js';
import { json, Trouble } from '../../js/trouble.js';
import { sizeFor } from '../../js/sizing.js';
import { Player, picture as frame, volume, sound, hushed, heard } from '../../js/player.js';
import { Screens } from '../../js/screens.js';
import { Pads } from '../../js/pads.js';
import { Showcase } from '../../js/showcase.js';
import { sleep } from './ui.js';
import { TOP } from './address.js';

export { link, asked, PLAY } from './address.js';
export { Player, Screens, Pads, frame, volume, sound, hushed, heard, store, keep, folder, keys, conf, probe };
export const attrs = sources.attrs;
export { tongue, ready, buildId };

// ---------------------------------------------------------------- the games and where they come from
const MINE = { kind: 'mine', id: 'mine', name: 'Added files', fixed: true };
export const order = (g) => g.title.replace(/^the /i, '');
export const initial = (g) => letter(plain(g.title));
const byName = new Intl.Collator('en', { numeric: true, sensitivity: 'base' }).compare;
export const sort = (games) =>
  games
    .map((g) => [order(g), g])
    .sort((a, b) => byName(a[0], b[0]))
    .map(([, g]) => g);

/** The list the site comes with. What it needs from the start is in the page, or in a file the page names (src/list.js). */
const LIST = document.getElementById('list');
const index = LIST.href ? await json(LIST.href, isIndex) : JSON.parse(LIST.textContent);
const FIXED = { kind: 'catalog', id: 'archive', name: 'Internet Archive', fixed: true };
export const list = new List(index, new URL('catalog/', TOP), FIXED);
/** Folders the visitor added. Older versions kept addresses here too; those are not read any more. */
const added = async () => {
  const all = await store.get('kv', 'sources').catch(() => null);
  return Array.isArray(all) ? all.filter((p) => p?.kind === 'folder' && p.handle) : [];
};
/** The places games come from: the site's list, added files, and the visitor's folders. */
export const places = async () => [FIXED, MINE, ...(await added())];
/**
 * The languages a game of the list can be had in, as `languages` of catalog.js has them, and which it is in `now`. None for
 * the visitor's own, for one that is there in one language only, and without a connection where its page of the list is not here.
 */
export async function speech(g) {
  if (g.source.kind !== 'catalog') return [];
  const had = g.whole ? g : await list.find(g.slug).catch(() => null);
  if (!had) return [];
  const all = languages(had.whole);
  const here = all.filter((o) => o.file === g.file);
  const now = here.find((o) => o.all.includes(tongue(g.slug))) ?? here[0];
  return all.length > 1 ? all.map((o) => ({ ...o, now: o === now, game: had })) : [];
}
/** The game as it will be in a language of `speech`: the one it is now, or another file. */
export const inLanguage = ({ game, language }) => {
  const e = edition({ ...game.whole, slug: game.slug }, language);
  return { ...e, id: `${FIXED.id}/${e.file}`, nth: game.nth, source: game.source };
};
/** From now on the game is in this language, wherever it is opened from. */
export const speak = ({ game, language }) => list.speak(game, language);
/** How a game has to be turned to stand upright (js/turn.js). What is kept of it here may be older than the list. */
export const turnOf = async (g) =>
  (
    (g.source.kind === 'catalog' &&
      (await list.find(g.slug).then(
        (x) => x?.file === g.file && x,
        () => null,
      ))) ||
    g
  ).turn ?? '';
/** What the phone tells a game of its language, if the visitor chose another than the browser's. */
export const told = (g) => {
  const l = g.slug && tongue(g.slug);
  return l && l !== tongue() ? l : undefined;
};
/** Every game of one place; a place that cannot be read answers an empty list and why. */
export async function gamesOf(place) {
  if (place === FIXED) return { games: list };
  try {
    return { games: await sources.list(place) };
  } catch (e) {
    return { games: [], error: e.message, ask: e.ask };
  }
}
/** The ten well-known games that are known to reach real play. They are in the list too, under the same `id`; one that is not on it now is left out. */
export const showcase = () =>
  Showcase.list().then(
    (all) =>
      all
        .map((g, i) => {
          const [nth, slug, other] = index.popular[i];
          const e = edition({ ...g, in: other, slug });
          return { ...e, id: e.file === g.file ? g.id : `${FIXED.id}/${e.file}`, nth, slug };
        })
        .filter((g) => g.slug),
    () => [],
  );
export async function addFolder(place) {
  place.id = 's' + Date.now().toString(36);
  await store.put('kv', 'sources', [...(await added()), place]);
  return place;
}
export async function dropFolder(id) {
  await store.put(
    'kv',
    'sources',
    (await added()).filter((p) => p.id !== id),
  );
}

/** The game that an address names: one of the visitor's `own` games, or of the list. An address can only choose from what is here; it cannot bring anything. */
export const named = async ({ slug, id }, own) => (slug ? list.find(slug) : own.find((g) => g.id === id));

/** Looks at files before anything is kept of them: which are no JAR at all, and which were never here. */
export async function look(files) {
  const bad = [];
  const fresh = [];
  for (const f of files.filter((one) => /\.jar$/i.test(one.name))) {
    const b = await f.arrayBuffer();
    const [p, k] = new Uint8Array(b, 0, Math.min(2, b.byteLength));
    if (p !== 0x50 || k !== 0x4b) bad.push(f);
    else if (!(await mine.had(b))) fresh.push(f);
  }
  return { bad, fresh };
}
/** What each JAR among the files says of itself, with the .jad that belongs to it: [{ file, jar, title, maker, attrs }]. */
export async function read(files) {
  await ready();
  const jads = files.filter((f) => /\.jad$/i.test(f.name));
  const jars = files.filter((f) => /\.jar$/i.test(f.name));
  const stem = (f) => f.name.toLowerCase().slice(0, -4);
  const out = [];
  for (const f of jars) {
    const jar = await f.arrayBuffer();
    let facts = fromFile(f.name);
    let empty = true;
    try {
      const p = probe(jar);
      const get = (k) => new RegExp(`^${k}:\\s*(.+)$`, 'mi').exec(p.manifest)?.[1].trim();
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
export async function addGames(games, sizes) {
  const out = [];
  for (const g of games) {
    const { file, jar, ...facts } = g;
    const had = await mine.facts(jar);
    const screen = sizes.get(g) ?? (had?.sized ? had.screen : undefined);
    out.push('mine/' + (await mine.add(file.name, jar, { ...facts, ...(screen && { screen, sized: true }) })));
  }
  return out;
}
/** What is kept of a game beside its file, enough to open it again without the list. */
export function record(g) {
  const { id, title, maker, size, sum, screen, turn, cover, file, slug, jad, attrs: paper, still, adult } = g;
  const { handle, ...source } = g.source;
  return {
    id,
    title,
    maker,
    size,
    sum,
    screen,
    ...(turn && { turn }),
    cover,
    file,
    slug,
    source: handle ? { ...source, handle } : source,
    ...(g.handle && { handle: g.handle, paper: g.paper }),
    jad,
    attrs: paper,
    ...(still !== undefined && { still }),
    ...(adult && { adult }),
  };
}
const played = async () =>
  (await store.under('games', 'seen/').catch(() => []))
    .map(([, g]) => g)
    .filter((g) => g.source?.kind in sources.KINDS);
/** Games played here, newest first, with the picture of where they were left. One of which it is not known what file it was cannot be opened and is not offered; its saves stay. */
export const recent = async () =>
  once((await played()).filter((g) => g.source.kind !== 'catalog' || g.sum).sort((a, b) => b.last - a.last));
/** A game played in two languages is there twice, by two files. It is shown once, as the first of them. */
const once = (games) => {
  const seen = new Set();
  return games.filter((g) => g.source.kind !== 'catalog' || (!seen.has(g.slug) && seen.add(g.slug)));
};
/** The list may have a game under another name or from another place than when it was played here. If it is the very same file, it goes on with its saves. */
export async function claim(g) {
  if (g.source.kind !== 'catalog' || (await store.get('games', 'seen/' + g.id))) return;
  const from = (await played()).find((x) => x.source.kind === 'catalog' && x.sum === g.sum && x.id !== g.id);
  // One that is on the list itself goes its own way. Without a connection there is no telling.
  if (
    from &&
    (await list.find(from.slug).then(
      (x) => x?.id !== from.id,
      () => false,
    ))
  )
    await moved(from, g);
}
/** Gives what is kept of the game `from` to the entry `to`, What `to` has already stays, and so does the older copy then. */
async function moved(from, to) {
  for (const [table, front] of [
    ['saves', ''],
    ['kv', 'settings/'],
  ]) {
    const v = await store.get(table, front + from.id);
    if (v === undefined || (await store.get(table, front + to.id)) !== undefined) continue;
    await store.put(table, front + to.id, v);
    await store.del(table, front + from.id);
  }
  for (const [k, s] of await store.under('states', from.id + '/')) {
    await store.put('states', to.id + k.slice(from.id.length), s);
    await store.del('states', k);
  }
  const had = await store.get('games', 'seen/' + to.id);
  const late = had?.last > from.last ? had : from;
  const now = { ...late, ...record(to), secs: (had?.secs ?? 0) + (from.secs ?? 0) };
  await store.put('games', 'seen/' + to.id, now);
  await store.del('games', 'seen/' + from.id);
  const jar = await store.get('jars', from.id); // the very same file, so it need not come again
  if (jar && !(await store.get('jars', to.id))) await keep.jars.write(to.id, jar, true, record(to));
  await keep.jars.drop(from.id);
}

/** The games of the list that are kept here, as far as it is known what they are. */
export async function downloaded() {
  const [all, before] = await Promise.all([keep.jars.list().catch(() => []), played()]);
  const was = new Map(before.map((g) => [g.id, g]));
  const last = (g) => was.get(g.id)?.last ?? 0;
  return once(
    all
      .map(([id, m]) => m.of ?? was.get(id))
      .filter((g) => g?.sum)
      .sort((a, b) => last(b) - last(a)),
  );
}

// ---------------------------------------------------------------- one game
/**
 * A game as any source would give it. The hand-written notes of the landing page's games (which
 * keys reach play, which use the digits) belong to that page; this one treats every game the same.
 * A machine-made note of the list, `still`, may be the finder's first try.
 */
const bare = ({ still, opening: _o, digits: _d, ...g }) => ({ ...g, still: still || undefined });
/** A picture of the game's best moment, found by the finder and kept: a Blob, or null when it has none. Whoever saves data sees those that are here. */
export const picture = async (g, signal) =>
  navigator.connection?.saveData ? known(g) : finder.find(bare(g), { signal }).then((n) => n.png ?? null);
/** What is kept already, without fetching: a Blob, null (none) or undefined (not known yet). */
export const known = (g) =>
  finder.kept(bare(g)).then(
    (n) => (n === undefined ? undefined : (n.png ?? null)),
    () => undefined,
  );
/** The JAR to play, from this browser or from its source, telling `on` how much has come. */
export const jar = (g, on) => keep.fetched(g, { played: true, on });
/** The screen a game was made for, as `240x320`: from the list, from when it was added, or asked of the game now. */
export const size = sizeFor;

/** How much of a picture changed between two frames, from 0 to 1. */
function change(a, b) {
  if (!a || !b || a.px.length !== b.px.length) return 1;
  const x = new Uint32Array(a.px.buffer, a.px.byteOffset, a.px.length >> 2);
  const y = new Uint32Array(b.px.buffer, b.px.byteOffset, b.px.length >> 2);
  let n = 0;
  for (let i = 0; i < x.length; i += 3) if (x[i] !== y[i]) n++;
  return n / (x.length / 3);
}
/** Whether a frame has something to look at: not nearly black, not one colour. */
function bright({ px }) {
  let sum = 0;
  let n = 0;
  const seen = new Set();
  for (let i = 0; i < px.length; i += 4 * 13) {
    sum += px[i + 2] * 0.3 + px[i + 1] * 0.59 + px[i] * 0.11;
    n++;
    if (seen.size < 8) seen.add(px[i] | (px[i + 1] << 8) | (px[i + 2] << 16));
  }
  return sum / n > 40 && seen.size > 3;
}
/** Waits until the game has drawn a frame worth showing, or `limit` ms for games that really start dark. */
export async function shown(p, limit = 3000) {
  const end = performance.now() + limit;
  while (performance.now() < end) {
    const s = await Promise.race([p.ask('shot'), sleep(400)]);
    if (s?.px && bright(s)) return true;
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
export function live(g, holder, tell) {
  const turn = new AbortController();
  const { signal } = turn;
  let player = null;
  (async () => {
    try {
      if (navigator.connection?.saveData) {
        tell('still');
        return;
      }
      tell('fetching', 0);
      const data = await keep.fetched(g, {
        on: (part) => {
          if (!signal.aborted) tell('fetching', part);
        },
      });
      signal.throwIfAborted();
      // Switching on starts as soon as the game is here: the emulator may take a while to arrive.
      tell('starting', 0);
      await ready();
      signal.throwIfAborted();
      const a = await attrs(g);
      const [width, height] = (await size(g, data, a)).split('x').map(Number);
      const note = await finder.find(bare(g), { signal, jar: data });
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
        can: 0,
        look: 'crisp',
        turn: g.turn,
        opening: { keys: note.keys, until: note.until },
      });
      const p = player;
      p.addEventListener(
        'lively',
        () => {
          p.lively = true;
        },
        { once: true },
      );
      p.addEventListener('opening', (e) => {
        if (!signal.aborted) tell('starting', e.detail.part);
      });
      p.addEventListener('state', ({ detail: s }) => {
        if ((s.fault || s.ended) && !signal.aborted) tell('failed', 0, s.kind);
      }); // also once it plays
      await new Promise((ok, no) => {
        p.addEventListener('lively', ok, { once: true });
        setTimeout(() => no(new Error('slow')), 30000);
        signal.addEventListener('abort', () => no(signal.reason));
        p.addEventListener('state', ({ detail: s }) => {
          if (s.fault || s.ended) no(new Trouble(s.kind, s.fault));
        });
      });
      // The picture stays until the game has drawn something brighter than its first, black frames.
      await shown(p);
      if (signal.aborted) return;
      // A menu stands still; play moves. Look at a few frames before showing it.
      let moving = 0;
      let last = await p.ask('shot');
      for (let i = 0; i < 5; i++) {
        await sleep(320);
        if (signal.aborted) return;
        const now = await p.ask('shot');
        if (change(last, now) > 0.04) moving++;
        last = now;
      }
      if (moving >= 3) tell('playing', 1);
      else {
        tell('still');
        p.close();
        player = null;
      }
    } catch (e) {
      if (!signal.aborted) player?.close();
      player = null;
      tell(e.message === 'slow' ? 'still' : 'failed', 0, e.kind);
    }
  })();
  return {
    close() {
      turn.abort();
      player?.close();
      player = null;
    },
    get player() {
      return player;
    },
  };
}
