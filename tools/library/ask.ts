// Answers questions about JARs, one JSON line each: {size: path, attrs} -> sizeOf; {still: path, screen, attrs} -> the moment worth a picture, the earliest that is nearly as good as the best. {shot: path, screen, attrs, keys, until, to: path} -> writes that moment as a PNG file.
import fs from 'node:fs'; // Limits count the time this process worked, so a busy computer changes no answer.
performance.now = () => {
  const u = process.cpuUsage();
  return (u.user + u.system) / 1000;
};
import readline from 'node:readline';
import zlib from 'node:zlib';
import { must } from '../lib/args.ts';
import type { Machine as Game } from '../../web/src/emulator/machine/machine.ts';
import type { Sizes } from '../../web/src/emulator/messages.ts';
import type { Way } from '../../web/src/emulator/discovery/game-opening.ts';
import { isNumber, isText, isTexts, listOf, recordOf } from '../../web/src/shared/guards.ts';
import { textOf } from '../../web/src/shared/errors.ts';
import type { Pair } from '../../web/src/emulator/player/rotation.ts';
const { load, Machine } = await import('../../web/src/emulator/machine/machine.ts');
const { sizeOf } = await import('../../web/src/emulator/discovery/screen-size.ts');
const { play, rate, way, WAYS, WORTH, DAWN } = await import('../../web/src/emulator/discovery/game-opening.ts');
const { localeOf } = await import('../../web/src/emulator/machine/locale.ts');
const { createHash } = await import('node:crypto');
await load(fs.readFileSync(new URL('../../web/bin/jasm.wasm', import.meta.url)));
const LOCALE = '@microedition.locale: en-US\n';

// The questions. Each has the path of its JAR under its own name.
interface AskSize {
  size: string;
  attrs?: string;
}
interface AskStill {
  still: string;
  screen: Pair;
  attrs?: string;
}
/** The moment is `keys` and `until`, or, without keys, `moment` as the list writes it: `a12500`. */
interface AskShot {
  shot: string;
  screen: Pair;
  to: string;
  attrs?: string;
  keys?: string;
  until?: number;
  moment?: string;
}
interface AskSpeak {
  speak: string;
  screen: Pair;
  langs: string[];
  attrs?: string;
}
interface AskViews {
  views: string;
  screen: Pair;
  way: string;
  at: number[];
  to: string;
  attrs?: string;
}
const isPair = (v: unknown): v is Pair => Array.isArray(v) && v.length === 2 && v.every(isNumber);
const isSize = recordOf<AskSize>({ size: isText }, { attrs: isText });
const isStill = recordOf<AskStill>({ still: isText, screen: isPair }, { attrs: isText });
const isShot = recordOf<AskShot>(
  { shot: isText, screen: isPair, to: isText },
  { attrs: isText, keys: isText, until: isNumber, moment: isText },
);
const isSpeak = recordOf<AskSpeak>({ speak: isText, screen: isPair, langs: isTexts }, { attrs: isText });
const isViews = recordOf<AskViews>(
  { views: isText, screen: isPair, way: isText, at: listOf(isNumber), to: isText },
  { attrs: isText },
);
type Answer =
  | Sizes
  | { still: string; rate: number }
  | { rate: number }
  | Spoken
  | { views: string[] }
  | { bad: string };
/** The languages a game follows; `random`: it is never twice the same, so nothing can be told. */
interface Spoken {
  follows: string[];
  random?: boolean;
}
function still(jar: ArrayBuffer, width: number, height: number, attrs: string) {
  const seen: [rate: number, way: string, at: number][] = [];
  for (const w of 'abc') {
    let m: Game | undefined;
    try {
      const own = new Set<number>();
      const t1 = performance.now();
      m = new Machine({ jar, width, height, now: DAWN, attrs: attrs + LOCALE });
      m.can = 32;
      for (const at of play(m, { keys: WAYS[w], until: 30000 }, { every: 500 })) {
        if (m.faced) own.add(at);
        if (performance.now() - t1 > 3000) break;
      }
      m.close();
      m = new Machine({ jar, width, height, now: DAWN, attrs: attrs + LOCALE });
      const px = new Uint8Array(m.size);
      const t = performance.now();
      let was = -1;
      for (const at of play(m, { keys: WAYS[w], until: 30000 }, { every: 500 })) {
        if (m.frame !== was && !own.has(at)) {
          was = m.frame;
          seen.push([rate(m.pixels(px), width), w, at]);
        }
        if (performance.now() - t > 3000) break;
      }
    } catch (e) {
      seen.push([0, 'a', 0]);
    }
    try {
      m?.close();
    } catch {
      // it is gone already
    }
    if (seen.some((x) => x[0] >= 0.88)) break; // no other way would be taken over this one
  }
  const top = Math.max(0, ...seen.map((s) => s[0]));
  const good = seen.filter((s) => s[0] >= top * 0.88).sort((x, y) => x[2] - y[2])[0] ?? [0, 'a', 0];
  return { still: good[0] < WORTH ? '' : good[1] + good[2], rate: +good[0].toFixed(3) };
}
function png(px: Uint8Array, w: number, h: number) {
  // BGRA bytes
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0, o = 0, i = 0; y < h; y++) {
    raw[o++] = 0;
    for (let x = 0; x < w; x++, i += 4) {
      raw[o++] = px[i + 2]!;
      raw[o++] = px[i + 1]!;
      raw[o++] = px[i]!;
    }
  }
  const part = (t: string, d: Buffer) => {
    const b = Buffer.concat([Buffer.from(t), d]);
    const n = Buffer.alloc(4);
    const c = Buffer.alloc(4);
    n.writeUInt32BE(d.length);
    c.writeUInt32BE(zlib.crc32(b));
    return Buffer.concat([n, b, c]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w);
  head.writeUInt32BE(h, 4);
  head.set([8, 2], 8);
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    part('IHDR', head),
    part('IDAT', zlib.deflateSync(raw)),
    part('IEND', Buffer.alloc(0)),
  ]);
}
/** The picture `still` found, by the same steps. */
function shot(jar: ArrayBuffer, width: number, height: number, attrs: string, { keys, until }: Way, to: string) {
  const m = new Machine({ jar, width, height, now: DAWN, attrs: attrs + LOCALE });
  const t = performance.now();
  try {
    for (const at of play(m, { keys, until }, { every: 500 })) if (at >= until || performance.now() - t > 8000) break;
    const px = m.pixels(new Uint8Array(m.size));
    const r = rate(px, width);
    fs.writeFileSync(to + '.part', png(px, width, height));
    fs.renameSync(to + '.part', to);
    return { rate: +r.toFixed(3) };
  } finally {
    try {
      m.close();
    } catch {
      // it is gone already
    }
  }
}
/**
 * Which of `langs` the game changes for: started for each, with the same keys at the same clock, some of its pictures are others
 * than those of the English phone, and than those of every other language, as a game shows them that does not know the language.
 */
function speak(jar: ArrayBuffer, width: number, height: number, attrs: string, langs: string[]): Spoken {
  const run = (l: string, w: string) => {
    const seen = new Map<string, string>();
    let m: Game | undefined;
    try {
      m = new Machine({ jar, width, height, now: DAWN, attrs: attrs + `@microedition.locale: ${localeOf(jar, l)}\n` });
      m.can = 32;
      const px = new Uint8Array(m.size);
      const t = performance.now();
      let was = -1;
      let h = '';
      for (const at of play(m, { keys: WAYS[w], until: 20000 }, { every: 500 })) {
        if (m.frame !== was) {
          was = m.frame;
          h = createHash('md5').update(m.pixels(px)).digest('hex');
        }
        seen.set(w + at, h);
        if (at >= 20000 || performance.now() - t > 3000) break;
      }
    } catch (e) {
      seen.set('stopped', textOf(e));
    }
    try {
      m?.close();
    } catch {
      // it is gone already
    }
    return seen;
  };
  const apart = (a: Map<string, string>, b: Map<string, string>) => {
    let n = 0;
    for (const [k, v] of a) if (b.has(k) && b.get(k) !== v) n++;
    return n > 1;
  };
  const other = langs.filter((l) => l !== 'en');
  const found = new Set<string>();
  for (const w of 'ab') {
    const en = run('en', w);
    if (apart(en, run('en', w))) return { follows: [...found], random: true }; // then nothing can be told
    const by = new Map(
      other
        .filter((l) => !found.has(l))
        .map((l): [string, Map<string, string>] => [l, run(l, w)])
        .filter(([, s]) => apart(en, s)),
    );
    for (const [l, s] of by) if ([...by].every(([k, t]) => k === l || apart(s, t))) found.add(l);
    if (found.size === other.length) break;
  }
  return { follows: langs.filter((l) => found.has(l) || (l === 'en' && found.size)) };
}
/** What is seen on the way into the game: a picture at every time of `at`, if it is another than the last, at `to` with the time added. */
function views(jar: ArrayBuffer, width: number, height: number, attrs: string, way: string, at: number[], to: string) {
  const m = new Machine({ jar, width, height, now: DAWN, attrs: attrs + LOCALE });
  const t = performance.now();
  const out: string[] = [];
  m.can = 32;
  try {
    const px = new Uint8Array(m.size);
    let was = -1;
    let k = 0;
    for (const now of play(m, { keys: WAYS[way], until: at.at(-1) ?? 0 }, { every: 100 })) {
      if (now >= (at[k] ?? Infinity)) {
        while (now >= (at[k] ?? Infinity)) k++;
        if (m.frame !== was) {
          was = m.frame;
          m.pixels(px);
          if (rate(px, width) > 0) {
            fs.writeFileSync(`${to}${now}.png`, png(px, width, height));
            out.push(`${to}${now}.png`);
          }
        }
      }
      if (k >= at.length || performance.now() - t > 5000) break;
    }
  } finally {
    try {
      m.close();
    } catch {
      // it is gone already
    }
  }
  return { views: out };
}
const read = (file: string) => new Uint8Array(fs.readFileSync(file)).buffer;
function answer(q: unknown): Answer {
  if (isViews(q)) return views(read(q.views), ...q.screen, q.attrs ?? '', q.way, q.at, q.to);
  if (isSpeak(q)) return speak(read(q.speak), ...q.screen, q.attrs ?? '', q.langs);
  if (isShot(q)) {
    const to = q.keys ? { keys: q.keys, until: must(q.until, 'until') } : way(must(q.moment, 'keys or a moment'));
    return shot(read(q.shot), ...q.screen, q.attrs ?? '', to, q.to);
  }
  if (isSize(q)) return sizeOf({ jar: read(q.size), attrs: q.attrs ?? '' });
  if (isStill(q)) return still(read(q.still), ...q.screen, q.attrs ?? '');
  throw new Error(`not a question: ${JSON.stringify(q)}`);
}
for await (const l of readline.createInterface({ input: process.stdin })) {
  const q: unknown = JSON.parse(l);
  let r: Answer;
  try {
    r = answer(q);
  } catch (e) {
    r = { bad: textOf(e).slice(0, 200) };
  }
  process.stdout.write(JSON.stringify(r) + '\n');
}
