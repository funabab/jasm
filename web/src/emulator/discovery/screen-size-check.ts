// The page's side of size.ts: which screen a game was made for, found out of sight.
//
//   const x = examine(jar, attrs)
//   await x.size          { how: 'own' | 'any' | 'unsure', sizes: [[w, h], ...] }, the likeliest first
//   await x.shots(sizes, at)  [{ size, at, px }], the same moment of the game at each size, RGBA; px may be null
//   x.end()               lets go of it, at any time
import * as store from '../storage/database.ts';
import { loaded, probe } from '../machine/machine.ts';
import { ready as emulator } from '../machine/module.ts';
import type { SizeJob, SizeResult, Sizes, Still } from '../messages.ts';
import type { Pair } from '../player/rotation.ts';
import { isText } from '../../shared/guards.ts';

/** `240x320` as numbers, or undefined for something else. */
export function pair(s: string): Pair | undefined {
  const [w = 0, h = 0] = s.split('x').map(Number);
  return w > 0 && h > 0 ? [w, h] : undefined;
}
const USUAL: Pair[] = [
  [240, 320],
  [176, 208],
  [128, 128],
];
export interface Examination {
  size: Promise<Sizes>;
  shots(sizes: Pair[], at?: number): Promise<Still[]>;
  end(): void;
}

const LIMIT = 10000; // ms; a game that says nothing by then is given the usual guess
const guess = (jar: ArrayBuffer): Sizes => {
  let s: Pair | undefined;
  try {
    s = pair(probe(jar).screen);
  } catch {
    /* not a game after all */
  }
  const same = (a: Pair, b?: Pair) => a[0] === b?.[0] && a[1] === b[1];
  return { how: 'unsure', sizes: s ? [s, ...USUAL.filter((u) => !same(u, s))] : USUAL };
};

/** `had` is an answer from before, when only pictures are wanted. */
export function examine(jar: ArrayBuffer, attrs = '', had?: Sizes): Examination {
  let w: Worker | null = null;
  let n = 0;
  let over = false;
  const waits = new Map<number, (r: SizeResult | null) => void>();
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
  const call = (job: (id: number) => SizeJob) =>
    new Promise<SizeResult | null>((ok) => {
      if (!w) return ok(null);
      const id = ++n;
      const t = setTimeout(end, LIMIT);
      waits.set(id, (v) => {
        clearTimeout(t);
        ok(v);
      });
      w.postMessage(job(id));
    });
  const ready = emulator().then(() => {
    if (over) return;
    w = new Worker(new URL('../workers/screen-size-worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = ({ data }: MessageEvent<SizeResult>) => {
      const f = waits.get(data.id);
      waits.delete(data.id);
      f?.(data);
    };
    w.onerror = end;
  });
  const size = ready
    .then(() => call((id) => ({ id, what: 'game', core: loaded(), jar, attrs, had })))
    .then((r) => (r?.what === 'game' && r.ok?.sizes.length ? r.ok : guess(jar)));
  return {
    size,
    shots: (sizes, at) =>
      size
        .catch(() => null) // without the emulator there are no pictures, and the rest goes on
        .then(() => call((id) => ({ id, what: 'shots', sizes, at })))
        .then((r) => (r?.what === 'shots' && r.ok) || sizes.map((s) => ({ size: s, px: null }))),
    end,
  };
}

const asked = new Map<string, Promise<string>>();
/** The size to run a game at that came without one, as `240x320`: asked once and kept. */
export function sizeFor(g: { id: string; screen?: string }, jar: ArrayBuffer, attrs: string): Promise<string> {
  if (g.screen) return Promise.resolve(g.screen);
  const key = `size/${g.id}/${jar.byteLength}`;
  let a = asked.get(key);
  if (!a) {
    a = (async () => {
      const had = await store.get('kv', key, isText).catch(() => null);
      if (had) return had;
      const x = examine(jar, attrs);
      const { sizes } = await x.size;
      const s = (sizes[0] ?? [240, 320]).join('x');
      x.end();
      store.put('kv', key, s).catch(() => {});
      return s;
    })().catch((e: unknown) => {
      asked.delete(key);
      throw e;
    });
    asked.set(key, a);
  }
  return a;
}
