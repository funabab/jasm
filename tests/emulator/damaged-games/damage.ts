import fs from 'node:fs';
import path from 'node:path';
import { must } from '../../../tools/lib/args.ts';
import { claimSizeOfEveryFile, readZip, writeZip } from './zip-file.ts';
import type { ZipEntry } from './zip-file.ts';

interface Game {
  name: string;
  jar: Buffer;
  entries: ZipEntry[];
}
export interface DamagedGame {
  damage: string;
  jar: Buffer;
  game: string;
}
type RandomBelow = (limit: number) => number;

const GOLDEN_RATIO = 0x9e3779b1;
const TWO_HUNDRED_MB = 200e6;
const ALMOST_4_GB = 0xfffffff0;
const CLASS_HEADER_BYTES = 600;
const FILE_HEADER_BYTES = 64;
const LARGEST_DIRECTORY_BYTES = 4000;
const LARGEST_HOLE_BYTES = 5000;
const TELLING_BYTES = [0, 1, 0x7f, 0x80, 0xff];
const MANIFEST = 'META-INF/MANIFEST.MF';
const SMALL_MANIFEST = Buffer.from('MIDlet-1: A,,A\n');

const isClass = (name: string) => name.endsWith('.class');
const isManifest = (name: string) => /MANIFEST/i.test(name);
const isOtherFile = (name: string) => !isClass(name) && !isManifest(name);

const MADE_BY_HAND: [damage: string, make: () => Buffer][] = [
  ['empty', () => Buffer.alloc(0)],
  ['two letters', () => Buffer.from('PK')],
  ['an empty zip', () => writeZip([])],
  ['a zip of text', () => writeZip([['a.txt', Buffer.from('hello')]])],
  ['only a manifest', () => writeZip([[MANIFEST, SMALL_MANIFEST]])],
  [
    'says 4 GB',
    () => {
      const jar = writeZip([
        [MANIFEST, SMALL_MANIFEST],
        ['A.class', Buffer.alloc(100)],
      ]);
      claimSizeOfEveryFile(jar, ALMOST_4_GB);
      return jar;
    },
  ],
  [
    '200 MB of nothing',
    () =>
      writeZip([
        [MANIFEST, SMALL_MANIFEST],
        ['A.class', Buffer.alloc(TWO_HUNDRED_MB)],
      ]),
  ],
  ['a manifest of 200 MB', () => writeZip([[MANIFEST, Buffer.alloc(TWO_HUNDRED_MB, 'a')]])],
];

function randomNumbers(seed: number): RandomBelow {
  let state = seed;
  return (limit) => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return Math.floor((((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32) * limit);
  };
}

function damages(random: RandomBelow): Record<string, (game: Game) => Buffer> {
  const changeBytes = (data: Buffer, count: number) => {
    const changed = Buffer.from(data);
    for (let i = 0; i < count && changed.length; i++) {
      const at = random(changed.length);
      changed[at] = random(3) ? random(256) : must(TELLING_BYTES[random(TELLING_BYTES.length)], 'a byte');
    }
    return changed;
  };
  const changeStart = (data: Buffer, bytes: number, count: number) =>
    Buffer.concat([changeBytes(data.subarray(0, bytes), count), data.subarray(bytes)]);
  const changeOneFile = (
    entries: ZipEntry[],
    isWanted: (name: string) => boolean,
    change: (data: Buffer) => Buffer,
  ) => {
    const wanted = entries.filter(([name]) => isWanted(name));
    const chosen = wanted.length ? wanted[random(wanted.length)] : undefined;
    return writeZip(entries.map((entry) => (entry === chosen ? [entry[0], change(entry[1])] : entry)));
  };
  const changeFiles = (entries: ZipEntry[], isWanted: (name: string) => boolean, change: (data: Buffer) => Buffer) =>
    writeZip(entries.map(([name, data]) => [name, isWanted(name) ? change(data) : data]));

  return {
    cut: ({ jar }) => jar.subarray(0, random(jar.length)),
    bytes: ({ jar }) => changeBytes(jar, 1 + random(40)),
    directory: ({ jar }) => {
      const changed = Buffer.from(jar);
      const start = Math.max(0, changed.length - LARGEST_DIRECTORY_BYTES);
      for (let i = 0; i < 1 + random(12); i++) changed[start + random(changed.length - start)] = random(256);
      return changed;
    },
    hole: ({ jar }) => {
      const changed = Buffer.from(jar);
      const start = random(changed.length);
      return changed.fill(0, start, Math.min(changed.length, start + random(LARGEST_HOLE_BYTES)));
    },
    random: () =>
      Buffer.concat([
        Buffer.from('PK\x03\x04', 'latin1'),
        Buffer.from(Array.from({ length: random(3000) }, () => random(256))),
      ]),
    'one class': ({ entries }) => changeOneFile(entries, isClass, (data) => changeBytes(data, 1 + random(6))),
    "a class's names": ({ entries }) =>
      changeOneFile(entries, isClass, (data) => changeStart(data, CLASS_HEADER_BYTES, 1 + random(4))),
    classes: ({ entries }) => changeFiles(entries, isClass, (data) => changeBytes(data, 1 + random(3))),
    'short classes': ({ entries }) =>
      changeFiles(entries, isClass, (data) => (random(4) ? data : data.subarray(0, random(data.length)))),
    'other files': ({ entries }) => changeFiles(entries, isOtherFile, (data) => changeBytes(data, 1 + random(30))),
    'the start of other files': ({ entries }) =>
      changeFiles(entries, isOtherFile, (data) => changeStart(data, FILE_HEADER_BYTES, 1 + random(5))),
    missing: ({ entries }) => writeZip(entries.filter(() => random(5))),
    manifest: ({ entries }) => changeOneFile(entries, isManifest, (data) => changeBytes(data, 1 + random(10))),
  };
}

export class DamagedGames {
  readonly #games: Game[];

  constructor(files: readonly string[]) {
    this.#games = files.map((file) => {
      const jar = fs.readFileSync(file);
      return { name: path.basename(file), jar, entries: readZip(jar) };
    });
  }

  make(number: number): DamagedGame {
    const madeByHand = MADE_BY_HAND[number];
    if (madeByHand) return { damage: madeByHand[0], jar: madeByHand[1](), game: '-' };
    const random = randomNumbers(Math.imul(number, GOLDEN_RATIO));
    const game = must(this.#games[random(this.#games.length)], 'a game to damage');
    const all = Object.entries(damages(random));
    const [damage, make] = must(all[random(all.length)], 'a damage');
    return { damage, jar: make(game), game: game.name };
  }
}
