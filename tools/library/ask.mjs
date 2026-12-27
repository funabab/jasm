// Answers questions about JARs, one JSON line each: {size: path, attrs} -> sizeOf; {still: path, screen, attrs} -> the moment worth a picture, the earliest that is nearly as good as the best. {shot: path, screen, attrs, keys, until, to: path} -> writes that moment as a PNG file.
import fs from 'node:fs'; // Limits count the time this process worked, so a busy computer changes no answer.
performance.now = () => {
  const u = process.cpuUsage();
  return (u.user + u.system) / 1000;
};
import readline from 'node:readline';
import zlib from 'node:zlib';
const R = new URL('../../web/', import.meta.url).pathname;
const { load, Machine } = await import(R + 'js/core.js');
const { sizeOf } = await import(R + 'js/size.js');
const { play, rate, way, WAYS, WORTH, DAWN } = await import(R + 'js/opening.js');
const { localeOf } = await import(R + 'js/locale.js');
const { createHash } = await import('node:crypto');
await load(fs.readFileSync(R + 'bin/jasm.wasm'));
const LOCALE = '@microedition.locale: en-US\n';
function still(jar, width, height, attrs) {
  const seen = [];
  for (const w of 'abc') {
    let m;
    try {
      const own = new Set();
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
function png(px, w, h) {
  // BGRA bytes
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0, o = 0, i = 0; y < h; y++) {
    raw[o++] = 0;
    for (let x = 0; x < w; x++, i += 4) {
      raw[o++] = px[i + 2];
      raw[o++] = px[i + 1];
      raw[o++] = px[i];
    }
  }
  const part = (t, d) => {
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
function shot(jar, width, height, attrs, { keys, until }, to) {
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
function speak(jar, width, height, attrs, langs) {
  const ab = jar.buffer.slice(jar.byteOffset, jar.byteOffset + jar.length);
  const run = (l, w) => {
    const seen = new Map();
    let m;
    try {
      m = new Machine({ jar, width, height, now: DAWN, attrs: attrs + `@microedition.locale: ${localeOf(ab, l)}\n` });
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
      seen.set('stopped', e.message);
    }
    try {
      m?.close();
    } catch {
      // it is gone already
    }
    return seen;
  };
  const apart = (a, b) => {
    let n = 0;
    for (const [k, v] of a) if (b.has(k) && b.get(k) !== v) n++;
    return n > 1;
  };
  const other = langs.filter((l) => l !== 'en');
  const found = new Set();
  for (const w of 'ab') {
    const en = run('en', w);
    if (apart(en, run('en', w))) return { follows: [...found], random: true }; // then nothing can be told
    const by = new Map(
      other
        .filter((l) => !found.has(l))
        .map((l) => [l, run(l, w)])
        .filter(([, s]) => apart(en, s)),
    );
    for (const [l, s] of by) if ([...by].every(([k, t]) => k === l || apart(s, t))) found.add(l);
    if (found.size === other.length) break;
  }
  return { follows: langs.filter((l) => found.has(l) || (l === 'en' && found.size)) };
}
/** What is seen on the way into the game: a picture at every time of `at`, if it is another than the last, at `to` with the time added. */
function views(jar, width, height, attrs, way, at, to) {
  const m = new Machine({ jar, width, height, now: DAWN, attrs: attrs + LOCALE });
  const t = performance.now();
  const out = [];
  m.can = 32;
  try {
    const px = new Uint8Array(m.size);
    let was = -1;
    let k = 0;
    for (const now of play(m, { keys: WAYS[way], until: at.at(-1) }, { every: 100 })) {
      if (now >= at[k]) {
        while (now >= at[k]) k++;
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
for await (const l of readline.createInterface({ input: process.stdin })) {
  const q = JSON.parse(l);
  let r;
  try {
    const jar = fs.readFileSync(q.size ?? q.still ?? q.shot ?? q.speak ?? q.views);
    r = q.views
      ? views(jar, ...q.screen, q.attrs ?? '', q.way, q.at, q.to)
      : q.speak
        ? speak(jar, ...q.screen, q.attrs ?? '', q.langs)
        : q.shot
          ? shot(jar, ...q.screen, q.attrs ?? '', q.keys ? q : way(q.moment), q.to)
          : q.size
            ? sizeOf({ jar, attrs: q.attrs ?? '' })
            : still(jar, ...q.screen, q.attrs ?? '');
  } catch (e) {
    r = { bad: String(e.message).slice(0, 200) };
  }
  process.stdout.write(JSON.stringify(r) + '\n');
}
