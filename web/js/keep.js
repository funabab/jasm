// Downloaded games and their pictures, kept in this browser so that none is fetched twice. Both
// have a limit; past it, those that went unused the longest go. A game somebody played counts as
// used a month later than it was, so looking through the library does not push it out. Files the
// visitor added, saves and saved moments are not touched: there may be no other copy of them.
//
//   const jar = await fetched(g)                  from here, or from its source and then kept
//   const jar = await fetched(g, { played: true })
import * as store from './store.js';
import * as sources from './sources/index.js';

const MB = 1048576, MONTH = 30 * 864e5;
/** The limits the settings offer for games. The list the site comes with is 134 MB in all. */
export const LIMITS = [50, 150, 500];
const usual = 150;

/** One kind of thing with a limit. Its values are in `table`; what is known of each, `{ size, used, played? }`, is in `games` under `mark`. */
class Shelf {
  constructor(table, front, mark, limit, stale) { Object.assign(this, { table, front, mark, limit, stale, timer: 0 }); }
  async read(id, played) {
    const v = await store.get(this.table, this.front + id).catch(() => undefined);
    if (v !== undefined) this.touch(id, sizeOf(v), played).catch(() => {});
    return v;
  }
  /** Notes that it was used. The time is not written again before `stale`, unless it was played. */
  touch(id, size, played) {
    const now = Date.now();
    return store.change('games', this.mark + id, (was) => (was && !played && now - was.used < this.stale ? undefined : { size, used: now, ...((played || was?.played) && { played: true }) }));
  }
  async write(id, v, played) {
    try { await store.put(this.table, this.front + id, v); }
    catch (e) {
      // The disk is full, or the browser allows no more: half of it makes room.
      if (e?.name !== 'QuotaExceededError') throw e;
      await this.sweep(0.5);
      await store.put(this.table, this.front + id, v);
    }
    await this.touch(id, sizeOf(v), played);
    clearTimeout(this.timer); this.timer = setTimeout(() => this.sweep().catch(() => {}), 1500);
  }
  async drop(id) { await store.del(this.table, this.front + id); await store.del('games', this.mark + id); if (this === jars) await store.del('jars', id + '.jad'); }
  /** What is here: `[id, { size, used, played }]`. Things kept before there was a limit are noted now, as old. */
  async list() {
    const [keys, known] = await Promise.all([store.keys(this.table), store.under('games', this.mark)]);
    const marks = new Map(known.map(([k, m]) => [k.slice(this.mark.length), m])), out = [];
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
    const all = await this.list(), most = await this.limit();
    let sum = all.reduce((n, [, m]) => n + m.size, 0);
    const goal = part ? Math.min(sum, most) * part : sum > most ? most * 0.9 : sum;
    all.sort(([, a], [, b]) => worth(a) - worth(b));
    for (const [id, m] of all) { if (sum <= goal) break; await this.drop(id); sum -= m.size; }
  }
}
const worth = (m) => m.used + (m.played ? MONTH : 0);
const sizeOf = (v) => v?.byteLength ?? v?.size ?? 0;
/** What the visitor chose, but never more than a quarter of what the browser gives the site. */
async function allowed() {
  const [mb, room] = await Promise.all([store.get('kv', 'keep').catch(() => 0), navigator.storage?.estimate?.().catch(() => null)]);
  return Math.min((mb || usual) * MB, room?.quota ? room.quota / 4 : Infinity);
}
export const jars = new Shelf('jars', '', 'jar/', allowed, 6e4);
export const pictures = new Shelf('games', 'still/', 'pic/', async () => 40 * MB, 864e5);

export const limit = async () => (await store.get('kv', 'keep')) || usual;
export async function setLimit(mb) { await store.put('kv', 'keep', mb); await jars.sweep(); }
/** How many games are kept and their bytes. */
export async function held() { const all = await jars.list(); return { games: all.length, bytes: all.reduce((n, [, m]) => n + m.size, 0) }; }
export async function clear() { for (const [id] of await jars.list()) await jars.drop(id); }

const coming = new Map();
/** Whether a game is on the visitor's own disk, or here since they added it. */
const here = (g) => ['folder', 'mine'].includes(g.source.kind);
/**
 * A game's JAR. Whoever asks for one that is on its way waits for the same download, which goes on
 * when they lose interest, since it is worth having.
 */
export async function fetched(g, { played = false } = {}) {
  if (here(g)) return sources.open(g);
  const had = await jars.read(g.id, played);
  if (had) return had;
  let p = coming.get(g.id);
  if (!p) {
    p = sources.open(g).then((jar) => {
      if (jar.byteLength < 4 || new DataView(jar).getUint16(0) !== 0x504b) throw new Error('What came back is not a JAR file.');
      jars.write(g.id, jar).catch(() => {});
      return jar;
    }).finally(() => coming.delete(g.id));
    coming.set(g.id, p);
  }
  const jar = await p;
  if (played) jars.touch(g.id, jar.byteLength, true).catch(() => {});
  return jar;
}
