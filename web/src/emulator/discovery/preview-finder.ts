// Notes on games made by the page itself: for any game from any source, the moment most worth
// showing on its sign and the presses that lead there, found once by finder-worker.ts and kept in
// this browser. A note is `{ kind, until, keys, rate }`: kind is play, moving (an intro or a moving
// title), still or title; without a kind there is nothing better than the painted sign.
import * as keep from '../games/download-cache.ts';
import * as sources from '../games/sources.ts';
import { loaded } from '../machine/machine.ts';
import { ready } from '../machine/module.ts';
import { pair, sizeFor } from './screen-size-check.ts';
import { Trouble } from '../../shared/errors.ts';
import { isBlob, isNumber, isText, oneOf, recordOf } from '../../shared/guards.ts';
import type { Best, FinderJob, FinderResult } from '../messages.ts';
import { isTurn } from '../games/game.ts';
import type { Game } from '../games/game.ts';
import type { Turn } from '../player/rotation.ts';

/** What is known of a game. Without a `kind` it has no picture worth showing. */
export interface Note {
  v: number;
  kind?: Best['kind'];
  until?: number;
  keys?: string;
  rate?: number;
  png?: Blob;
  turn?: Turn;
  fault?: string;
  /** For whoever looks into the finder itself. */
  ms?: number;
  log?: FinderResult['log'];
  screens?: FinderResult['screens'];
}
const isNote = recordOf<Omit<Note, 'log' | 'screens'>>(
  { v: isNumber },
  {
    kind: oneOf('play', 'moving', 'still', 'title'),
    until: isNumber,
    keys: isText,
    rate: isNumber,
    png: isBlob,
    turn: isTurn,
    fault: isText,
    ms: isNumber,
  },
);
type Wanted = Pick<Game, 'id' | 'title' | 'file' | 'source' | 'still' | 'turn' | 'sum' | 'size' | 'screen'> &
  Partial<Game>;
interface Job {
  g: Wanted;
  jar?: ArrayBuffer;
  debug?: boolean;
  signal: AbortSignal;
}
interface Waiting {
  job: Job;
  ok(n: Note): void;
  no(e: unknown): void;
}

const V = 16; // a new version of the finder looks again
// Most of the wait is for the Internet Archive, so more games are on their way than run at once.
const HANDS = navigator.hardwareConcurrency > 4 && !matchMedia('(pointer: coarse)').matches ? 2 : 1;
const FETCHES = 5;
const HUNG = 20000;
const waiting: Waiting[] = [];
const line: (() => void)[] = [];
const asked = new Map<string, { off: AbortController; job: Job; wanted: number; end: Promise<Note> }>();
let busy = 0;
let running = 0;

/** The note kept for a game: `{ kind, until, keys, rate, png }`, or undefined when nobody looked yet. */
export async function kept(g: { id: string; turn?: Turn }): Promise<Note | undefined> {
  const n = await keep.pictures.read(g.id, isNote);
  return n?.v === V && (n.turn ?? '') === (g.turn ?? '') ? n : undefined;
}
/**
 * The game's note, found now if it was not kept. Those asked for last come first; a `signal` calls
 * one off while it waits. A `jar` already at hand saves fetching it again. Several may ask for the
 * same game, its cover and the preview: it is looked at once, and called off when none of them wants it.
 */
export function find(
  g: Wanted,
  { signal, jar, debug }: { signal?: AbortSignal; jar?: ArrayBuffer; debug?: boolean } = {},
): Promise<Note> {
  if (signal?.aborted) return Promise.reject(signal.reason);
  let a = asked.get(g.id);
  if (!a) {
    const off = new AbortController();
    const job: Job = { g, jar, debug, signal: off.signal };
    const end = kept(g).then(
      (had) =>
        had ??
        new Promise<Note>((ok, no) => {
          off.signal.throwIfAborted();
          const w: Waiting = { job, ok, no };
          off.signal.addEventListener(
            'abort',
            () => {
              const i = waiting.indexOf(w);
              if (i >= 0) {
                waiting.splice(i, 1);
                no(off.signal.reason);
              }
            },
            { once: true },
          );
          waiting.push(w);
          void turn();
        }),
    );
    a = { off, job, wanted: 0, end };
    asked.set(g.id, a);
    end
      .catch(() => {})
      .finally(() => {
        if (asked.get(g.id) === a) asked.delete(g.id);
      });
  }
  const one = a;
  one.job.jar ??= jar;
  one.wanted++;
  if (!signal) return one.end;
  return new Promise((ok, no) => {
    signal.addEventListener(
      'abort',
      () => {
        no(signal.reason);
        if (!--one.wanted) {
          asked.delete(g.id);
          one.off.abort(signal.reason);
        }
      },
      { once: true },
    );
    one.end.then(ok, no);
  });
}
async function turn() {
  const next = busy < FETCHES && waiting.pop();
  if (!next) return;
  const { job, ok, no } = next;
  const { g, jar: given, debug, signal } = job;
  busy++;
  try {
    const [jar, attrs] = await Promise.all([given ?? keep.fetched(g), sources.attrs(g), ready()]);
    if (running >= HANDS) await new Promise<void>((go) => line.push(go));
    else running++;
    let out: FinderResult;
    try {
      signal.throwIfAborted();
      const [width, height] = pair(await sizeFor(g, jar, attrs)) ?? [240, 320];
      out = await work({ core: loaded(), jar, attrs, width, height, still: g.still || undefined, turn: g.turn, debug });
    } finally {
      const go = line.pop();
      if (go) go();
      else running--;
    }
    const note: Note = {
      v: V,
      ...out.note,
      png: out.png ?? undefined,
      turn: g.turn,
      ms: out.ms,
      log: out.log,
      fault: out.fault || undefined,
    };
    if (debug) note.screens = out.screens;
    keep.pictures.write(g.id, note).catch(() => {});
    ok(note);
  } catch (e) {
    no(e);
  }
  busy--;
  void turn();
}
/** One game in a worker of its own, ended afterwards so that its memory goes at once. */
function work(job: FinderJob): Promise<FinderResult> {
  return new Promise((ok, no) => {
    const w = new Worker(new URL('../workers/preview-finder-worker.ts', import.meta.url), { type: 'module' });
    // It has limits of its own (finder-worker.ts); a game that never gives the processor back does not come to them.
    const late = setTimeout(() => {
      end();
      ok({ fault: 'hung' });
    }, HUNG);
    const end = () => {
      clearTimeout(late);
      w.terminate();
    };
    w.onmessage = ({ data }: MessageEvent<FinderResult>) => {
      end();
      if (data.error) no(new Error(data.error));
      else ok(data);
    };
    w.onerror = (e) => {
      end();
      no(new Trouble('part', e.message ?? 'finder-worker.ts did not come'));
    };
    w.postMessage(job);
  });
}
