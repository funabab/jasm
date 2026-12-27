// The page's side of size.js: which screen a game was made for, found out of sight.
//
//   const x = examine(jar, attrs)
//   await x.size          { how: 'own' | 'any' | 'unsure', sizes: [[w, h], ...] }, the likeliest first
//   await x.shots(sizes, at)  [{ size, at, px }], the same moment of the game at each size, RGBA; px may be null
//   x.end()               lets go of it, at any time
import * as store from './store.js';
import { loaded, probe } from './core.js';
import { ready as emulator } from './wasm.js';

const LIMIT = 10000; // ms; a game that says nothing by then is given the usual guess
const guess = (jar) => {
  let s = '';
  try {
    s = probe(jar).screen;
  } catch {
    /* not a game after all */
  }
  return {
    how: 'unsure',
    sizes: [...new Set([s, '240x320', '176x208', '128x128'].filter(Boolean))].map((x) => x.split('x').map(Number)),
  };
};

/** `had` is an answer from before, when only pictures are wanted. */
export function examine(jar, attrs = '', had) {
  let w;
  let n = 0;
  let over = false;
  const waits = new Map();
  const none = () => {
    for (const f of waits.values()) f(null);
    waits.clear();
  };
  const end = () => {
    over = true;
    w?.terminate();
    w = null;
    none();
  };
  const call = (q) =>
    new Promise((ok) => {
      if (!w) return ok(null);
      const id = ++n;
      const t = setTimeout(end, LIMIT);
      waits.set(id, (v) => {
        clearTimeout(t);
        ok(v);
      });
      w.postMessage({ id, ...q });
    });
  const ready = emulator().then(() => {
    if (over) return;
    w = new Worker(new URL('./size-worker.js', import.meta.url), { type: 'module' });
    w.onmessage = ({ data }) => {
      const f = waits.get(data.id);
      waits.delete(data.id);
      f?.(data.ok ?? null);
    };
    w.onerror = end;
  });
  const size = ready
    .then(() => call({ core: loaded(), jar, attrs, had }))
    .then((r) => (r?.sizes.length ? r : guess(jar)));
  return {
    size,
    shots: (sizes, at) =>
      size.then(() => call({ sizes, at })).then((r) => r ?? sizes.map((s) => ({ size: s, px: null }))),
    end,
  };
}

const asked = new Map();
/** The size to run a game at that came without one, as `240x320`: asked once and kept. */
export function sizeFor(g, jar, attrs) {
  if (g.screen) return Promise.resolve(g.screen);
  const key = `size/${g.id}/${jar.byteLength}`;
  if (!asked.has(key))
    asked.set(
      key,
      (async () => {
        const had = await store.get('kv', key).catch(() => null);
        if (had) return had;
        const x = examine(jar, attrs);
        const { sizes } = await x.size;
        const s = sizes[0].join('x');
        x.end();
        store.put('kv', key, s).catch(() => {});
        return s;
      })().catch((e) => {
        asked.delete(key);
        throw e;
      }),
    );
  return asked.get(key);
}
