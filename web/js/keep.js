// Downloaded games and their pictures, kept in this browser so that none is fetched twice. Both
// have a limit; past it, those that went unused the longest go. A game somebody played counts as
// used a month later than it was, so looking through the library does not push it out. Files the
// visitor added, saves and saved moments are not touched: there may be no other copy of them.
//
//   const jar = await fetched(g)                  from here, or from its source and then kept
//   const jar = await fetched(g, { played: true })
import * as store from './store.js';
import * as sources from './sources/index.js';

const MB = 1048576;
const MONTH = 30 * 864e5;
/** The limits the settings offer for games. A game is a tenth of a megabyte to one. */
export const LIMITS = [50, 150, 500];
const usual = 150;

/** One kind of thing with a limit. Its values are in `table`; what is known of each, `{ size, used, played?, of? }`, is in `games` under `mark`. */
class Shelf {
  constructor(table, front, mark, limit, stale) {
    Object.assign(this, { table, front, mark, limit, stale, timer: 0 });
  }
  async read(id, played, of) {
    const v = await store.get(this.table, this.front + id).catch(() => undefined);
    if (v !== undefined) this.touch(id, sizeOf(v), played, of).catch(() => {});
    return v;
  }
  /** Notes that it was used, and with `of` what it is. The time is not written again before `stale`, unless it was played. */
  touch(id, size, played, of) {
    const now = Date.now();
    return store.change('games', this.mark + id, (was) =>
      was && !played && now - was.used < this.stale && (was.of || !of)
        ? undefined
        : {
            size,
            used: now,
            ...((of ?? was?.of) && { of: of ?? was.of }),
            ...((played || was?.played) && { played: true }),
          },
    );
  }
  async write(id, v, played, of) {
    try {
      await store.put(this.table, this.front + id, v);
    } catch (e) {
      // The disk is full, or the browser allows no more: half of it makes room.
      if (e?.name !== 'QuotaExceededError') throw e;
      await this.sweep(0.5);
      await store.put(this.table, this.front + id, v);
    }
    await this.touch(id, sizeOf(v), played, of);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.sweep().catch(() => {}), 1500);
  }
  async drop(id) {
    await store.del(this.table, this.front + id);
    await store.del('games', this.mark + id);
  }
  /** What is here: `[id, { size, used, played }]`. Things kept before there was a limit are noted now, as old. */
  async list() {
    const [keys, known] = await Promise.all([store.keys(this.table), store.under('games', this.mark)]);
    const marks = new Map(known.map(([k, m]) => [k.slice(this.mark.length), m]));
    const out = [];
    for (const k of keys) {
      if (!k.startsWith(this.front) || (this === jars && (k.startsWith('mine/') || k.endsWith('.jad')))) continue;
      const id = k.slice(this.front.length);
      let m = marks.get(id);
      marks.delete(id);
      if (!m) {
        const seen = await store.get('games', 'seen/' + id);
        m = { size: sizeOf(await store.get(this.table, k)), used: seen?.last ?? 0, ...(seen && { played: true }) };
        await store.put('games', this.mark + id, m);
      }
      out.push([id, m]);
    }
    for (const id of marks.keys()) await store.del('games', this.mark + id);
    return out;
  }
  /** Past the limit, takes out the least used until a tenth of it is free. With `part`, takes out all but that part in any case. */
  async sweep(part) {
    const all = await this.list();
    const most = await this.limit();
    let sum = all.reduce((n, [, m]) => n + m.size, 0);
    const goal = part ? Math.min(sum, most) * part : sum > most ? most * 0.9 : sum;
    all.sort(([, a], [, b]) => worth(a) - worth(b));
    for (const [id, m] of all) {
      if (sum <= goal) break;
      await this.drop(id);
      sum -= m.size;
    }
  }
}
const worth = (m) => m.used + (m.played ? MONTH : 0);
const sizeOf = (v) => v?.byteLength ?? v?.size ?? v?.png?.size ?? 0;
/** What the visitor chose, but never more than a quarter of what the browser gives the site. */
async function allowed() {
  const [mb, room] = await Promise.all([limit().catch(() => usual), navigator.storage?.estimate?.().catch(() => null)]);
  return Math.min(mb * MB, room?.quota ? room.quota / 4 : Infinity);
}
export const jars = new Shelf('jars', '', 'jar/', allowed, 6e4);
/** What finder.js found out about games: mostly their pictures. */
export const pictures = new Shelf('games', 'find/', 'pic/', async () => 40 * MB, 864e5);

export const limit = async () => {
  const mb = await store.get('kv', 'keep');
  return mb > 0 ? +mb : usual;
};
export async function setLimit(mb) {
  await store.put('kv', 'keep', mb);
  await jars.sweep();
}
/** How many games are kept and their bytes. */
export async function held() {
  const all = await jars.list();
  return { games: all.length, bytes: all.reduce((n, [, m]) => n + m.size, 0) };
}
/** Puts something there is no other copy of, a save or a moment. When the browser has no room left, downloaded games make some. */
export async function precious(table, key, v) {
  try {
    await store.put(table, key, v);
  } catch (e) {
    if (e?.name !== 'QuotaExceededError') throw e;
    await jars.sweep(0.5);
    await store.put(table, key, v);
  }
}
export async function clear() {
  for (const [id] of await jars.list()) await jars.drop(id);
}

// The Internet Archive takes two seconds to unpack a game however small, so several are on their way
// at once. A browser holds six connections to a server; one stays free for the game somebody picks.
const LINES = 5;
const coming = new Map();
const waiting = [];
let busy = 0;
function send(p) {
  const i = waiting.indexOf(p);
  if (i >= 0) waiting.splice(i, 1);
  busy++;
  p.go();
}
/**
 * A game's JAR. Whoever asks for one that is on its way waits for the same download, which goes on
 * when they lose interest, since it is worth having. The one asked for last goes first, and one
 * that is to be `played` at once. `on` hears how much of it has come, from 0 to 1.
 */
export async function fetched(g, { played = false, on } = {}) {
  if (sources.own(g)) return sources.open(g);
  const { handle: _h, cover: _c, thumb: _t, last: _l, secs: _s, nth: _n, ...of } = g; // without the list, it is known by this
  const had = await jars.read(g.id, played, of);
  // What an older version kept was not checked, and a disk can go wrong: only the right file is used again.
  if (had && (await sources.genuine(g, had))) return had;
  let p = coming.get(g.id);
  if (!p) {
    coming.set(g.id, (p = { hear: new Set() }));
    p.jar = new Promise((ok) => {
      p.go = ok;
    })
      .then(() =>
        sources.open(g, (part) => {
          for (const f of p.hear) f(part);
        }),
      )
      .then((jar) => {
        jars.write(g.id, jar, false, of).catch(() => {});
        return jar;
      })
      .finally(() => {
        coming.delete(g.id);
        busy--;
        if (waiting.length && busy < LINES) send(waiting.at(-1));
      });
    waiting.push(p);
    if (busy < LINES) send(p);
  }
  if (played && waiting.includes(p)) send(p);
  if (on) p.hear.add(on);
  const jar = await p.jar;
  if (played) jars.touch(g.id, jar.byteLength, true).catch(() => {});
  return jar;
}
