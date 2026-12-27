// Looks whether the files of the Internet Archive that the list of games points into are still the
// ones that were checked. The list has their checksums (`packs` in web/catalog/archive.json); the
// Archive's own notes on an item have those of today. An item's "last updated" is no use for this:
// it changes with every review somebody writes.
//
//   node tools/watch.mjs [--report FILE.md] [--names FOLDER]     what changed; writes web/catalog/hidden.json
//   node tools/watch.mjs --names FOLDER --save                   keeps the names in each pack, to compare with later
//
// The site is built without the games of the packs in hidden.json (web/src/list.ts) until somebody
// has looked and written the new checksums into the list. Nothing is hidden because the Archive
// cannot be reached: the player opens no file but the very one that was checked anyway.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
const args = process.argv.slice(2);
const option = (n) => (args.includes(n) ? args.splice(args.indexOf(n), 2)[1] : null);
const report = option('--report');
const folder = option('--names');
const save = args.includes('--save');
const catalog = path.join(import.meta.dirname, '../web/catalog');
const list = JSON.parse(fs.readFileSync(catalog + '/archive.json', 'utf8'));
const packs = Object.entries(list.packs);
const at = (p) => 'https://archive.org/download/' + p.split('/').map(encodeURIComponent).join('/');
const kept = (p) => path.join(folder, p.replace(/[^\w.-]+/g, '_') + '.tsv.gz');

async function get(url, range, tries = 4) {
  for (let i = 1; ; i++)
    try {
      const r = await fetch(url, {
        headers: range && { range: `bytes=${range[0]}-${range[1]}` },
        signal: AbortSignal.timeout(60000),
      });
      if (!r.ok || (range && r.status !== 206)) throw new Error(`${r.status} ${url}`);
      return range ? Buffer.from(await r.arrayBuffer()) : await r.json();
    } catch (e) {
      if (i === tries) throw e;
      await new Promise((go) => setTimeout(go, i * 3000));
    }
}
/** Names and checksums of what is in a zip, from the directory at its end: the zip itself is not downloaded. */
async function names(pack, size) {
  const url = at(pack);
  const end = await get(url, [Math.max(0, size - 70000), size - 1]);
  const i = end.lastIndexOf('PK\x05\x06', undefined, 'latin1');
  let n = end.readUInt32LE(i + 12);
  let from = end.readUInt32LE(i + 16);
  if (n === 0xffffffff || from === 0xffffffff) {
    const k = end.lastIndexOf('PK\x06\x06', undefined, 'latin1');
    n = Number(end.readBigUInt64LE(k + 40));
    from = Number(end.readBigUInt64LE(k + 48));
  }
  const d = await get(url, [from, from + n - 1]);
  const out = new Map();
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

const items = new Map();
const changed = [];
const unsure = [];
await Promise.all(
  [...new Set(packs.map(([p]) => p.split('/')[0]))].map(async (id) => {
    // An item that is gone answers with nothing at all; so does the Archive on a bad day, so it is asked twice.
    const ask = () => get('https://archive.org/metadata/' + id).catch(() => null);
    let is = await ask();
    if (is && !Object.keys(is).length) {
      await new Promise((go) => setTimeout(go, 20000));
      is = await ask();
    }
    items.set(id, is);
  }),
);
for (const [pack, was] of packs) {
  const [id, ...rest] = pack.split('/');
  const item = items.get(id);
  if (!item || (!('files' in item) && !item.is_dark && Object.keys(item).length)) {
    unsure.push(pack);
    continue;
  }
  const now = item.files?.find((f) => f.name === rest.join('/'));
  if (now?.sha1 !== was.sha1) changed.push({ pack, now });
}
if (save) {
  fs.mkdirSync(folder, { recursive: true });
  const left = packs.filter(([p]) => p.endsWith('.zip'));
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      for (let x; (x = left.pop());) {
        const [pack, { size }] = x;
        const all = await names(pack, size);
        fs.writeFileSync(kept(pack), zlib.gzipSync([...all].map((y) => y.join('\t')).join('\n'), { level: 9 }));
        console.log(`${pack}: ${all.size} names`);
      }
    }),
  );
}
const place = (g) => decodeURIComponent(/^https:/.test(g.file) ? g.file : list.base + g.file);
const out = [];
const files = list.games.flatMap((g) => [g, ...Object.values(g.in ?? {})]);
for (const { pack, now } of changed) {
  const games = files.filter((g) =>
    place(g)
      .replace(/^https:\/\/archive\.org\/(download|cors)\//, '')
      .startsWith(pack),
  );
  out.push(
    `## ${pack}\n`,
    now
      ? `Uploaded again on ${new Date(now.mtime * 1000).toISOString().slice(0, 10)}: ${packs.find(([p]) => p === pack)[1].size} bytes before, ${now.size} now.`
      : 'It is no longer there.',
    `${games.length} games of the list are in it and are hidden until somebody has looked.\n`,
  );
  if (!now || !pack.endsWith('.zip')) continue;
  try {
    const have = await names(pack, +now.size);
    const was =
      folder && fs.existsSync(kept(pack))
        ? new Map(
            zlib
              .gunzipSync(fs.readFileSync(kept(pack)))
              .toString()
              .split('\n')
              .map((l) => l.split('\t')),
          )
        : null;
    const show = (title, all) => {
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
        games.map((g) => place(g).split(pack + '/')[1]).filter((n) => !have.has(n)),
      );
  } catch (e) {
    out.push(`The names in it could not be read: ${e.message}`);
  }
}
fs.writeFileSync(catalog + '/hidden.json', JSON.stringify(changed.map((c) => c.pack)));
if (report) fs.writeFileSync(report, out.join('\n') + '\n');
console.log(changed.length ? out.join('\n') : `${packs.length - unsure.length} files are the ones that were checked.`);
if (unsure.length) console.log(`The Archive did not answer for: ${unsure.join(', ')}`);
