// Looks whether the files of the Internet Archive that the list of games points into are still the
// ones that were checked. The list has their checksums (`packs` in web/catalog/archive.json); the
// Archive's own notes on an item have those of today. An item's "last updated" is no use for this:
// it changes with every review somebody writes.
//
//   node tools/library/watch-packs.ts [--report FILE.md] [--names FOLDER]     what changed; writes web/catalog/hidden.json
//   node tools/library/watch-packs.ts --names FOLDER --save                   keeps the names in each pack, to compare with later
//
// The site is built without the games of the packs in hidden.json (web/src/build/catalog-files.ts) until somebody
// has looked and written the new checksums into the list. Nothing is hidden because the Archive
// cannot be reached: the player opens no file but the very one that was checked anyway.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { isRecord, isText, recordOf } from '../../web/src/shared/guards.ts';
import { textOf } from '../../web/src/shared/errors.ts';
import type { Release } from '../../web/src/emulator/games/game.ts';
import { Args, must } from '../lib/args.ts';
import { catalog, readList } from './list.ts';
/** A file as the Archive's notes on its item have it: all of it as text, `mtime` in seconds. */
interface Noted {
  name: string;
  sha1?: string;
  size?: string;
  mtime?: string;
}
const isNoted = recordOf<Noted>({ name: isText }, { sha1: isText, size: isText, mtime: isText });
const isList = (v: unknown): v is unknown[] => Array.isArray(v);
const args = new Args();
const report = args.value('--report');
const folder = args.value('--names');
const save = args.has('--save');
const list = readList();
const packs = Object.entries(list.packs);
const at = (p: string) => 'https://archive.org/download/' + p.split('/').map(encodeURIComponent).join('/');
const kept = (dir: string, p: string) => path.join(dir, p.replace(/[^\w.-]+/g, '_') + '.tsv.gz');

/** What is at `url`, or in the bytes `range` of it, as `take` reads it. */
async function get<T>(url: string, take: (r: Response) => Promise<T>, range?: [number, number]): Promise<T> {
  const tries = 4;
  for (let i = 1; ; i++)
    try {
      const r = await fetch(url, {
        headers: range && { range: `bytes=${range[0]}-${range[1]}` },
        signal: AbortSignal.timeout(60000),
      });
      if (!r.ok || (range && r.status !== 206)) throw new Error(`${r.status} ${url}`);
      return await take(r);
    } catch (e) {
      if (i === tries) throw e;
      await new Promise((go) => setTimeout(go, i * 3000));
    }
}
const bytes = async (r: Response) => Buffer.from(await r.arrayBuffer());
/** Names and checksums of what is in a zip, from the directory at its end: the zip itself is not downloaded. */
async function names(pack: string, size: number) {
  const url = at(pack);
  const end = await get(url, bytes, [Math.max(0, size - 70000), size - 1]);
  const i = end.lastIndexOf('PK\x05\x06', undefined, 'latin1');
  let n = end.readUInt32LE(i + 12);
  let from = end.readUInt32LE(i + 16);
  if (n === 0xffffffff || from === 0xffffffff) {
    const k = end.lastIndexOf('PK\x06\x06', undefined, 'latin1');
    n = Number(end.readBigUInt64LE(k + 40));
    from = Number(end.readBigUInt64LE(k + 48));
  }
  const d = await get(url, bytes, [from, from + n - 1]);
  const out = new Map<string, string>();
  for (let p = 0; d.readUInt32LE(p) === 0x02014b50;) {
    const long = d.readUInt16LE(p + 28);
    const name = d.toString('utf8', p + 46, p + 46 + long);
    if (!name.endsWith('/'))
      out.set(
        name,
        d
          .readUInt32LE(p + 16)
          .toString(16)
          .padStart(8, '0'),
      );
    p += 46 + long + d.readUInt16LE(p + 30) + d.readUInt16LE(p + 32);
    if (p + 4 > d.length) break;
  }
  return out;
}

const items = new Map<string, Record<string, unknown> | null>();
const changed: { pack: string; now: Noted | undefined }[] = [];
const unsure: string[] = [];
await Promise.all(
  [...new Set(packs.map(([p]) => p.split('/')[0] ?? p))].map(async (id) => {
    // An item that is gone answers with nothing at all; so does the Archive on a bad day, so it is asked twice.
    const ask = async () => {
      const v = await get('https://archive.org/metadata/' + id, (r): Promise<unknown> => r.json()).catch(() => null);
      return isRecord(v) ? v : null;
    };
    let is = await ask();
    if (is && !Object.keys(is).length) {
      await new Promise((go) => setTimeout(go, 20000));
      is = await ask();
    }
    items.set(id, is);
  }),
);
for (const [pack, was] of packs) {
  const [id = pack, ...rest] = pack.split('/');
  const item = items.get(id);
  if (!item || (!('files' in item) && !item.is_dark && Object.keys(item).length)) {
    unsure.push(pack);
    continue;
  }
  const noted = item.files ?? [];
  if (!isList(noted)) throw new Error(`the Archive's notes on ${id} are not what they were`);
  const now = noted.filter(isNoted).find((f) => f.name === rest.join('/'));
  if (now?.sha1 !== was.sha1) changed.push({ pack, now });
}
if (save) {
  const dir = must(folder, '--names FOLDER');
  fs.mkdirSync(dir, { recursive: true });
  const left = packs.filter(([p]) => p.endsWith('.zip'));
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      for (let x: (typeof packs)[number] | undefined; (x = left.pop());) {
        const [pack, { size }] = x;
        const all = await names(pack, size);
        fs.writeFileSync(kept(dir, pack), zlib.gzipSync([...all].map((y) => y.join('\t')).join('\n'), { level: 9 }));
        console.log(`${pack}: ${all.size} names`);
      }
    }),
  );
}
const place = (g: Release) => decodeURIComponent(/^https:/.test(g.file) ? g.file : list.base + g.file);
const out: string[] = [];
const files = list.games.flatMap((g): Release[] => [g, ...Object.values(g.in ?? {})]);
for (const { pack, now } of changed) {
  const games = files.filter((g) =>
    place(g)
      .replace(/^https:\/\/archive\.org\/(download|cors)\//, '')
      .startsWith(pack),
  );
  out.push(
    `## ${pack}\n`,
    now
      ? `Uploaded again on ${new Date(+(now.mtime ?? NaN) * 1000).toISOString().slice(0, 10)}: ${list.packs[pack]?.size} bytes before, ${now.size} now.`
      : 'It is no longer there.',
    `${games.length} games of the list are in it and are hidden until somebody has looked.\n`,
  );
  if (!now || !pack.endsWith('.zip')) continue;
  try {
    const have = await names(pack, +(now.size ?? NaN));
    const was =
      folder && fs.existsSync(kept(folder, pack))
        ? new Map(
            zlib
              .gunzipSync(fs.readFileSync(kept(folder, pack)))
              .toString()
              .split('\n')
              .map((l): [string, string] => {
                const [n = '', c = ''] = l.split('\t');
                return [n, c];
              }),
          )
        : null;
    const show = (title: string, all: string[]) => {
      if (all.length)
        out.push(
          `${title}: ${all.length}\n`,
          ...all.slice(0, 200).map((n) => '    ' + n),
          all.length > 200 ? '    …' : '',
          '',
        );
    };
    if (was) {
      show(
        'Added',
        [...have.keys()].filter((n) => !was.has(n)),
      );
      show(
        'Gone',
        [...was.keys()].filter((n) => !have.has(n)),
      );
      show(
        'Changed',
        [...have].filter(([n, c]) => was.has(n) && was.get(n) !== c).map(([n]) => n),
      );
    } else
      show(
        'Games of the list that are gone',
        games.map((g) => place(g).split(pack + '/')[1] ?? place(g)).filter((n) => !have.has(n)),
      );
  } catch (e) {
    out.push(`The names in it could not be read: ${textOf(e)}`);
  }
}
fs.writeFileSync(catalog + '/hidden.json', JSON.stringify(changed.map((c) => c.pack)));
if (report) fs.writeFileSync(report, out.join('\n') + '\n');
console.log(changed.length ? out.join('\n') : `${packs.length - unsure.length} files are the ones that were checked.`);
if (unsure.length) console.log(`The Archive did not answer for: ${unsure.join(', ')}`);
