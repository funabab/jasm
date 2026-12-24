// Pictures of games, taken by running them unseen: `still(g)` answers with one, a PNG Blob of the
// game's own size, or with null when it has nothing worth showing. It is kept in this browser, so
// the next time costs nothing. No picture comes from anywhere else.
import * as store from './store.js';
import * as sources from './sources/index.js';
import { load, loaded, probe } from './core.js';

// Most of the wait is for the download, so more games are on their way than run at once.
const HANDS = navigator.hardwareConcurrency > 4 && !matchMedia('(pointer: coarse)').matches ? 2 : 1, FETCHES = 4;
const waiting = [], jars = new Map(), idle = [], line = [];
let busy = 0, running = 0;

/** The picture of a game if it was taken before; null when it has none, undefined when nobody knows. */
export const kept = (g) => (g.still === '' ? Promise.resolve(null) : store.get('games', 'still/' + g.id));

/** The game's JAR: from the store, from the last few looked at, or from its source. */
export async function jarOf(g, signal) {
  let jar = jars.get(g.id) ?? (['folder', 'mine'].includes(g.source.kind) ? null : await store.get('jars', g.id));
  signal?.throwIfAborted();
  jar ??= await sources.open(g);
  jars.delete(g.id); jars.set(g.id, jar);
  if (jars.size > 6) jars.delete(jars.keys().next().value);
  return jar;
}

/**
 * Takes a game's picture, or fetches the one kept. Those asked for last come first, since they are
 * what is on the screen now; give a `signal` to call one off.
 * @returns {Promise<Blob | null>}
 */
export async function still(g, { signal } = {}) {
  const had = await kept(g);
  if (had !== undefined) return had;
  signal?.throwIfAborted();
  return new Promise((ok, no) => {
    const job = { g, signal, ok, no };
    signal?.addEventListener('abort', () => { const i = waiting.indexOf(job); if (i >= 0) waiting.splice(i, 1); no(signal.reason); }, { once: true });
    waiting.push(job); turn();
  });
}
async function turn() {
  if (busy >= FETCHES || !waiting.length) return;
  const { g, signal, ok, no } = waiting.pop();
  busy++; turn();
  try {
    const [jar, attrs] = await Promise.all([jarOf(g, signal), sources.attrs(g), load(() => fetch(new URL('../bin/jasm.wasm', import.meta.url)))]);
    signal?.throwIfAborted();
    const [width, height] = (g.screen || probe(jar).screen || '240x320').split('x').map(Number);
    const blob = await take({ jar, attrs, width, height, still: g.still }, signal);
    store.put('games', 'still/' + g.id, blob).catch(() => {});
    ok(blob);
  } catch (e) { no(e); }
  busy--; turn();
}
async function take(job, signal) {
  if (running >= HANDS) await new Promise((ok) => line.push(ok)); else running++;
  try { signal?.throwIfAborted(); return await run(job, signal); } finally { if (line.length) line.shift()(); else running--; }
}
function run(job, signal) {
  return new Promise((ok, no) => {
    const w = idle.pop() ?? new Worker(new URL('./still-worker.js', import.meta.url), { type: 'module' });
    const off = () => { w.terminate(); no(signal.reason); };
    const end = () => signal?.removeEventListener('abort', off);
    signal?.addEventListener('abort', off, { once: true });
    w.onmessage = ({ data }) => { end(); idle.push(w); if ('blob' in data) ok(data.blob); else no(new Error(data.error)); };
    w.onerror = (e) => { end(); w.terminate(); no(new Error(e.message)); };
    w.postMessage({ core: loaded(), ...job });
  });
}
