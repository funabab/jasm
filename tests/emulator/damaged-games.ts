// Damages games in many ways and opens each as the player does. Whatever a file holds, the emulator
// has to answer: the game runs, ends, or stops with a fault that says why. It must not crash (a trap
// of WebAssembly) nor stay in one call for good. Every damaged file has a number; the same number and
// the same games give the same file again.
//
// usage: node tests/emulator/damaged-games.ts [--count N] [--seconds N] [--from N] [--case N] [--keep FILE] [--wasm FILE] [JAR ...]
//   Without JARs it takes Red Route and those made for testing that are in .blood/. --case plays one
//   number alone, and --keep writes its file. A module built with --symbols names the functions.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { Args, must } from '../../tools/lib/args.ts';
import { isArrayBuffer, isNumber, isString, recordOf } from '../../web/src/shared/guards.ts';
import { errorMessage } from '../../web/src/shared/errors.ts';
const top = path.join(import.meta.dirname, '../..');
const SLOW = 5000; // a call may take this long on a busy computer

/** What a worker starts with: the module, and where it writes what it is doing. */
interface Given {
  wasm: string;
  step: Int32Array;
}
/** A damaged file, and its number. */
interface Job {
  jar: ArrayBuffer;
  seed: number;
}
const isGiven = recordOf<Given>({ wasm: isString, step: (v) => v instanceof Int32Array }, {});
const isJob = recordOf<Job>({ jar: isArrayBuffer, seed: isNumber }, {});

if (!isMainThread) {
  const { loadCore: load, probeJar: probe, Machine } = await import('../../web/src/emulator/machine/machine.ts');
  const port = must(parentPort, 'the way back from a worker');
  const given: unknown = workerData;
  if (!isGiven(given)) throw new Error('a worker needs its module and its step');
  await load(fs.readFileSync(given.wasm));
  // Where it happened: the innermost functions of the emulator, without what every panic goes through.
  const place = (e: Error) =>
    `${e.name === 'RuntimeError' ? e.message : `${e.name} ${e.message}`} @ ${[
      ...(e.stack ?? '').matchAll(
        /at (?:async )?([^\s(]+) \((wasm|file)[^)]*?(?:wasm-function\[(\d+)\]|([\w.-]+\.[jt]s:\d+))/g,
      ),
    ]
      .map(([, name = '', , n, js]) =>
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
  port.on('message', (job: unknown) => {
    if (!isJob(job)) throw new Error('a worker takes a file and its number');
    const { jar, seed } = job;
    const at = (what: number) => {
      given.step[0] = what;
    };
    let said;
    try {
      at(1);
      probe(jar);
      at(2);
      const m = new Machine({ jar, width: 240, height: 320, now: 1e12, zone: 0 });
      const faces = (seed & 1) === 1; // whether the host shows the phone's own screens
      m.hostFeatures = faces ? 32 : 0;
      at(3);
      let now = 1e12;
      let n = 0;
      const end = performance.now() + 700;
      const KEYS = [-5, -6, -2, -1, 53, -7, -3, -4];
      while (now < 1e12 + 6000 && performance.now() < end && !m.fault && !m.hasEnded) {
        now += Math.max(1, Math.min(m.advance(now, 20000), 50));
        if (++n % 16 === 0) m.key(must(KEYS[(n >> 5) % KEYS.length], 'a key'), !((n >> 4) & 1)); // presses go on, so screens behind the first are seen too
        if (n % 8 === 0) {
          m.changedPicture();
          if (faces) void m.screenJson;
        }
      }
      said = m.fault ? 'fault: ' + m.fault : m.hasEnded ? 'ended' : 'runs';
    } catch (e) {
      said = 'CRASH ' + (e instanceof Error ? place(e) : errorMessage(e));
    }
    port.postMessage(said);
  });
  port.postMessage('ready');
} else {
  const args = new Args();
  const one = args.value('--case');
  const count = args.number('--count', one === null ? 1500 : 1);
  const seconds = args.number('--seconds', 600);
  const from = one === null ? args.number('--from', 0) : +one;
  const keep = args.value('--keep');
  const wasm = path.resolve(args.value('--wasm') ?? path.join(top, 'web/bin/jasm.wasm'));
  const everything = args.has('--all');
  const files = args.rest.length
    ? args.rest
    : [
        path.join(top, 'web/demo/red-route.jar'),
        ...['screens', 'letters', 'probe', 'reply', 'bench']
          .map((n) => path.join(top, '.blood', n + '.jar'))
          .filter((f) => fs.existsSync(f)),
      ];

  // ---------------------------------------------------------------- the files of a JAR, and a JAR of files
  type Entry = [name: string, data: Buffer];
  function entries(b: Buffer): Entry[] {
    const out: Entry[] = [];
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
  function pack(all: Entry[]): Buffer {
    const a: Buffer[] = [];
    const c: Buffer[] = [];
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
  const rnd = (n: number) => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n);
  };
  const ODD = [0, 1, 0x7f, 0x80, 0xff];
  const flip = (b: Buffer, n: number) => {
    const c = Buffer.from(b);
    for (let i = 0; i < n && c.length; i++) c[rnd(c.length)] = rnd(3) ? rnd(256) : ODD[rnd(ODD.length)]!;
    return c;
  };
  const isClass = (n: string) => /\.class$/.test(n);
  const isManifest = (n: string) => /MANIFEST/i.test(n);
  const some = (all: Entry[], is: (name: string) => boolean, f: (d: Buffer) => Buffer) => {
    const c = all.map((x): Entry => [...x]);
    const i = c.filter((x) => is(x[0]));
    if (i.length) {
      const x = must(i[rnd(i.length)], 'a file');
      x[1] = f(x[1]);
    }
    return pack(c);
  };
  /** A game: its path, its bytes, and the files in it. */
  interface Source {
    f: string;
    b: Buffer;
    e: Entry[];
  }
  const HOW: Record<string, (s: Source) => Buffer> = {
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
  const FIRST: [how: string, make: () => Buffer][] = [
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
    .map((f): Source | null => {
      const b = fs.readFileSync(f);
      try {
        return { f, b, e: entries(b) };
      } catch {
        return null;
      }
    })
    .filter((s) => s !== null);
  const make = (n: number): [how: string, jar: Buffer, of: string] => {
    const first = FIRST[n];
    if (first) return [first[0], first[1](), '-'];
    seed = Math.imul(n, 0x9e3779b1);
    const s = must(srcs[rnd(srcs.length)], 'a game to damage');
    const names = Object.keys(HOW);
    const how = must(names[rnd(names.length)], 'a damage');
    return [how, must(HOW[how], how)(s), path.basename(s.f)];
  };

  // ---------------------------------------------------------------- the runs
  const STEP = ['', 'reading its manifest', 'opening', 'playing'];
  const end = Date.now() + seconds * 1000;
  /** How often an answer came, to which damage, the first cases, and of which games. */
  interface Tally {
    n: number;
    how: Set<string>;
    cases: number[];
    of: Set<string>;
  }
  const tally = new Map<string, Tally>();
  const slow: string[] = [];
  let next = from;
  let done = 0;
  await Promise.all(
    Array.from({ length: Math.min(count, Math.max(1, os.availableParallelism() >> 1)) }, async () => {
      const start = async () => {
        const step = new Int32Array(new SharedArrayBuffer(4));
        const given: Given = { wasm, step };
        const w = new Worker(new URL(import.meta.url), { workerData: given });
        await new Promise((r) => {
          w.once('message', r);
        });
        return { w, step };
      };
      let { w, step } = await start();
      while (next < from + count && Date.now() < end) {
        const n = next++;
        const [how, jar, of] = make(n);
        if (keep && one) fs.writeFileSync(keep, jar);
        const t = performance.now();
        let timer: NodeJS.Timeout | undefined;
        const said = await new Promise<string>((r) => {
          const w0 = w;
          timer = setTimeout(() => r(`HANG while ${STEP[step[0] ?? 0]}`), SLOW);
          w0.once('message', (m: unknown) => r(String(m)));
          w0.once('error', (e) => r('CRASH of the worker: ' + errorMessage(e)));
          const job: Job = { jar: new Uint8Array(jar).buffer, seed: n };
          w0.postMessage(job);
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
        const had: Tally = tally.get(key) ?? { n: 0, how: new Set(), cases: [], of: new Set() };
        had.n++;
        had.how.add(how);
        had.of.add(of);
        if (had.cases.length < 4) had.cases.push(n);
        tally.set(key, had);
        if (/^HANG|of the worker/.test(said)) {
          await w.terminate();
          ({ w, step } = await start());
        }
      }
      await w.terminate();
    }),
  );
  const all = [...tally].sort((a, b) => b[1].n - a[1].n);
  const wrong = all.filter(([k]) => /^(CRASH|HANG)/.test(k));
  const line = ([k, v]: [string, Tally]) =>
    `${String(v.n).padStart(5)}  ${k}\n         cases ${v.cases.join(' ')} · ${[...v.how].join(', ')} · ${[...v.of].join(' ')}`.slice(
      0,
      700,
    );
  if (everything || one) for (const x of all) console.log(line(x));
  else for (const x of wrong) console.log(line(x));
  if (slow.length) console.log(`slow: ${slow.slice(0, 10).join('; ')}`);
  const ends = (re: RegExp) => all.filter(([k]) => re.test(k)).reduce((n, [, v]) => n + v.n, 0);
  console.log(
    `${done} damaged files: ${ends(/^runs/)} run, ${ends(/^ended/)} end, ${ends(/^fault/)} stop with a reason, ${ends(/^CRASH/)} crash, ${ends(/^HANG/)} hang`,
  );
  process.exit(wrong.length ? 1 : 0);
}
