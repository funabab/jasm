// Damages games in many ways and opens each as the player does. Whatever a file holds, the emulator
// has to answer: the game runs, ends, or stops with a fault that says why. It must not crash (a trap
// of WebAssembly) nor stay in one call for good. Every damaged file has a number; the same number and
// the same games give the same file again.
//
// usage: node tools/fuzz.mjs [--count N] [--seconds N] [--from N] [--case N] [--keep FILE] [--wasm FILE] [JAR ...]
//   Without JARs it takes Red Route and those made for testing that are in .blood/. --case plays one
//   number alone, and --keep writes its file. A module built with --symbols names the functions.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
const top = path.join(import.meta.dirname, '..');
const SLOW = 5000; // a call may take this long on a busy computer

if (!isMainThread) {
  const { load, probe, Machine } = await import('../web/js/core.ts');
  await load(fs.readFileSync(workerData.wasm));
  // Where it happened: the innermost functions of the emulator, without what every panic goes through.
  const place = (e) =>
    `${e.name === 'RuntimeError' ? e.message : `${e.name} ${e.message}`} @ ${[
      ...e.stack.matchAll(
        /at (?:async )?([^\s(]+) \((wasm|file)[^)]*?(?:wasm-function\[(\d+)\]|([\w.-]+\.[jt]s:\d+))/g,
      ),
    ]
      .map(([, name, , n, js]) =>
        js
          ? `${name} ${js}`
          : /^wasm/.test(name)
            ? `#${n}`
            : name
                .replace(/^.*?\.tmp\./, '')
                .replace(/^blood\$(jasm_jasm\.)?/, '')
                .replace(/\$[0-9a-f]{32}$/, ''),
      )
      .filter((n) => !/panic|abort|blood_rt|blood_trap|unreachable/i.test(n))
      .slice(0, 5)
      .join(' < ')}`.replace(/\s+/g, ' ');
  parentPort.on('message', ({ jar, seed }) => {
    const at = (what) => {
      workerData.step[0] = what;
    };
    let said;
    try {
      at(1);
      probe(jar);
      at(2);
      const m = new Machine({ jar, width: 240, height: 320, now: 1e12, zone: 0 });
      m.can = seed & 1 ? 32 : 0;
      at(3);
      let now = 1e12;
      let n = 0;
      const end = performance.now() + 700;
      const KEYS = [-5, -6, -2, -1, 53, -7, -3, -4];
      while (now < 1e12 + 6000 && performance.now() < end && !m.fault && !m.ended) {
        now += Math.max(1, Math.min(m.advance(now, 20000), 50));
        if (++n % 16 === 0) m.key(KEYS[(n >> 5) % KEYS.length], !((n >> 4) & 1)); // presses go on, so screens behind the first are seen too
        if (n % 8 === 0) {
          m.picture();
          if (m.can) void m.face;
        }
      }
      said = m.fault ? 'fault: ' + m.fault : m.ended ? 'ended' : 'runs';
    } catch (e) {
      said = 'CRASH ' + place(e);
    }
    parentPort.postMessage(said);
  });
  parentPort.postMessage('ready');
} else {
  const args = process.argv.slice(2);
  const option = (n, or) => (args.includes(n) ? args.splice(args.indexOf(n), 2)[1] : or);
  const one = option('--case');
  const count = +option('--count', one === undefined ? 1500 : 1);
  const seconds = +option('--seconds', 600);
  const from = +(one ?? option('--from', 0));
  const keep = option('--keep');
  const wasm = path.resolve(option('--wasm', path.join(top, 'web/bin/jasm.wasm')));
  const files = args.length
    ? args
    : [
        path.join(top, 'web/demo/red-route.jar'),
        ...['screens', 'letters', 'probe', 'reply', 'bench']
          .map((n) => path.join(top, '.blood', n + '.jar'))
          .filter((f) => fs.existsSync(f)),
      ];

  // ---------------------------------------------------------------- the files of a JAR, and a JAR of files
  function entries(b) {
    const out = [];
    for (let i = b.length - 22; i >= 0; i--)
      if (b.readUInt32LE(i) === 0x06054b50) {
        let p = b.readUInt32LE(i + 16);
        for (let k = b.readUInt16LE(i + 10); k > 0; k--) {
          const n = b.readUInt16LE(p + 28);
          const l = b.readUInt32LE(p + 42);
          const how = b.readUInt16LE(p + 10);
          const size = b.readUInt32LE(p + 20);
          const at = l + 30 + b.readUInt16LE(l + 26) + b.readUInt16LE(l + 28);
          const raw = b.subarray(at, at + size);
          out.push([b.toString('latin1', p + 46, p + 46 + n), how ? zlib.inflateRawSync(raw) : Buffer.from(raw)]);
          p += 46 + n + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
        }
        break;
      }
    return out;
  }
  function pack(all) {
    const a = [];
    const c = [];
    let at = 0;
    for (const [n, d] of all) {
      const name = Buffer.from(n, 'latin1');
      const z = zlib.deflateRawSync(d, { level: 1 });
      const h = Buffer.alloc(30);
      const e = Buffer.alloc(46);
      h.writeUInt32LE(0x04034b50);
      h.writeUInt16LE(20, 4);
      h.writeUInt16LE(8, 8);
      h.writeUInt32LE(zlib.crc32(d), 14);
      h.writeUInt32LE(z.length, 18);
      h.writeUInt32LE(d.length, 22);
      h.writeUInt16LE(name.length, 26);
      e.writeUInt32LE(0x02014b50);
      h.copy(e, 6, 4, 30);
      e.writeUInt32LE(at, 42);
      a.push(h, name, z);
      c.push(e, name);
      at += 30 + name.length + z.length;
    }
    const cd = Buffer.concat(c);
    const t = Buffer.alloc(22);
    t.writeUInt32LE(0x06054b50);
    t.writeUInt16LE(all.length, 8);
    t.writeUInt16LE(all.length, 10);
    t.writeUInt32LE(cd.length, 12);
    t.writeUInt32LE(at, 16);
    return Buffer.concat([...a, cd, t]);
  }

  // ---------------------------------------------------------------- damage
  let seed = 0;
  const rnd = (n) => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n);
  };
  const ODD = [0, 1, 0x7f, 0x80, 0xff];
  const flip = (b, n) => {
    const c = Buffer.from(b);
    for (let i = 0; i < n && c.length; i++) c[rnd(c.length)] = rnd(3) ? rnd(256) : ODD[rnd(ODD.length)];
    return c;
  };
  const isClass = (n) => /\.class$/.test(n);
  const isManifest = (n) => /MANIFEST/i.test(n);
  const some = (all, is, f) => {
    const c = all.map((x) => [...x]);
    const i = c.filter((x) => is(x[0]));
    if (i.length) {
      const x = i[rnd(i.length)];
      x[1] = f(x[1]);
    }
    return pack(c);
  };
  const HOW = {
    cut: ({ b }) => b.subarray(0, rnd(b.length)),
    bytes: ({ b }) => flip(b, 1 + rnd(40)),
    directory: ({ b }) => {
      const c = Buffer.from(b);
      const at = Math.max(0, c.length - 4000);
      for (let i = 0; i < 1 + rnd(12); i++) c[at + rnd(c.length - at)] = rnd(256);
      return c;
    },
    hole: ({ b }) => {
      const c = Buffer.from(b);
      const p = rnd(c.length);
      c.fill(0, p, Math.min(c.length, p + rnd(5000)));
      return c;
    },
    random: () =>
      Buffer.concat([
        Buffer.from('PK\x03\x04', 'latin1'),
        Buffer.from(Array.from({ length: rnd(3000) }, () => rnd(256))),
      ]),
    'one class': ({ e }) => some(e, isClass, (d) => flip(d, 1 + rnd(6))),
    'a class’s names': ({ e }) =>
      some(e, isClass, (d) => Buffer.concat([flip(d.subarray(0, 600), 1 + rnd(4)), d.subarray(600)])),
    classes: ({ e }) => pack(e.map(([n, d]) => [n, isClass(n) ? flip(d, 1 + rnd(3)) : d])),
    'short classes': ({ e }) => pack(e.map(([n, d]) => [n, isClass(n) && !rnd(4) ? d.subarray(0, rnd(d.length)) : d])),
    'other files': ({ e }) => pack(e.map(([n, d]) => [n, isClass(n) || isManifest(n) ? d : flip(d, 1 + rnd(30))])),
    'the start of other files': ({ e }) =>
      pack(
        e.map(([n, d]) => [
          n,
          isClass(n) || isManifest(n) ? d : Buffer.concat([flip(d.subarray(0, 64), 1 + rnd(5)), d.subarray(64)]),
        ]),
      ),
    missing: ({ e }) => pack(e.filter(() => rnd(5))),
    manifest: ({ e }) => some(e, isManifest, (d) => flip(d, 1 + rnd(10))),
  };
  const M = 'META-INF/MANIFEST.MF';
  const small = Buffer.from('MIDlet-1: A,,A\n');
  const liar = () => {
    const b = pack([
      [M, small],
      ['A.class', Buffer.alloc(100)],
    ]);
    for (let i = 0; i < b.length - 28; i++) if (b.readUInt32LE(i) === 0x02014b50) b.writeUInt32LE(0xfffffff0, i + 24);
    return b;
  };
  const FIRST = [
    ['empty', () => Buffer.alloc(0)],
    ['two letters', () => Buffer.from('PK')],
    ['an empty zip', () => pack([])],
    ['a zip of text', () => pack([['a.txt', Buffer.from('hello')]])],
    ['only a manifest', () => pack([[M, small]])],
    ['says 4 GB', liar],
    [
      '200 MB of nothing',
      () =>
        pack([
          [M, small],
          ['A.class', Buffer.alloc(200e6)],
        ]),
    ],
    ['a manifest of 200 MB', () => pack([[M, Buffer.alloc(200e6, 'a')]])],
  ];
  const srcs = files
    .map((f) => {
      const b = fs.readFileSync(f);
      try {
        return { f, b, e: entries(b) };
      } catch {
        return null;
      }
    })
    .filter(Boolean);
  const make = (n) => {
    if (n < FIRST.length) return [FIRST[n][0], FIRST[n][1](), '-'];
    seed = Math.imul(n, 0x9e3779b1);
    const s = srcs[rnd(srcs.length)];
    const names = Object.keys(HOW);
    const how = names[rnd(names.length)];
    return [how, HOW[how](s), path.basename(s.f)];
  };

  // ---------------------------------------------------------------- the runs
  const STEP = ['', 'reading its manifest', 'opening', 'playing'];
  const end = Date.now() + seconds * 1000;
  const tally = new Map();
  const slow = [];
  let next = from;
  let done = 0;
  await Promise.all(
    Array.from({ length: Math.min(count, Math.max(1, os.availableParallelism() >> 1)) }, async () => {
      let w;
      let step;
      const start = () => {
        step = new Int32Array(new SharedArrayBuffer(4));
        w = new Worker(new URL(import.meta.url), { workerData: { wasm, step } });
        return new Promise((r) => {
          w.once('message', r);
        });
      };
      await start();
      while (next < from + count && Date.now() < end) {
        const n = next++;
        const [how, jar, of] = make(n);
        if (keep && one) fs.writeFileSync(keep, jar);
        const t = performance.now();
        let timer;
        const said = await new Promise((r) => {
          const w0 = w;
          timer = setTimeout(() => r(`HANG while ${STEP[step[0]]}`), SLOW);
          w0.once('message', r);
          w0.once('error', (e) => r('CRASH of the worker: ' + e.message));
          w0.postMessage({ jar: new Uint8Array(jar).buffer, seed: n });
        });
        clearTimeout(timer);
        w.removeAllListeners('error');
        w.removeAllListeners('message');
        done++;
        const ms = Math.round(performance.now() - t);
        if (ms > 2500 && !/^HANG/.test(said)) slow.push(`${n} ${ms} ms, ${how}: ${said.slice(0, 80)}`);
        const key = one
          ? said
          : said.replace(/(fault: .{0,40}).*/s, '$1').replace(/\d+(?!\])/g, (d) => (/^CRASH/.test(said) ? d : '#'));
        const had = tally.get(key) ?? { n: 0, how: new Set(), cases: [], of: new Set() };
        had.n++;
        had.how.add(how);
        had.of.add(of);
        if (had.cases.length < 4) had.cases.push(n);
        tally.set(key, had);
        if (/^HANG|of the worker/.test(said)) {
          await w.terminate();
          await start();
        }
      }
      await w.terminate();
    }),
  );
  const all = [...tally].sort((a, b) => b[1].n - a[1].n);
  const wrong = all.filter(([k]) => /^(CRASH|HANG)/.test(k));
  const line = ([k, v]) =>
    `${String(v.n).padStart(5)}  ${k}\n         cases ${v.cases.join(' ')} · ${[...v.how].join(', ')} · ${[...v.of].join(' ')}`.slice(
      0,
      700,
    );
  if (args.includes('--all') || one) for (const x of all) console.log(line(x));
  else for (const x of wrong) console.log(line(x));
  if (slow.length) console.log(`slow: ${slow.slice(0, 10).join('; ')}`);
  const ends = (re) => all.filter(([k]) => re.test(k)).reduce((n, [, v]) => n + v.n, 0);
  console.log(
    `${done} damaged files: ${ends(/^runs/)} run, ${ends(/^ended/)} end, ${ends(/^fault/)} stop with a reason, ${ends(/^CRASH/)} crash, ${ends(/^HANG/)} hang`,
  );
  process.exit(wrong.length ? 1 : 0);
}
