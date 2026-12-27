// Checks the list of games as it stands in web/catalog/archive.json, without playing anything:
// that every entry is whole and no game is in it twice, that the landing page's games are all there
// (their links in web/src/landing/billboard-games.ts are put right where an address changed), and, with
// --sample N, that N files out of all the packs come from the Internet Archive as the site fetches
// them, with the size and the fingerprint the list has.
//
//   node tools/library/check.ts [--sample N] [--before OLD.json]     OLD.json: says what is new and what is gone
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { address } from '../../web/src/emulator/games/game-addresses.ts';
import { allowed } from '../../web/src/emulator/games/allowed-hosts.ts';
import type { Listed, Release } from '../../web/src/emulator/games/game.ts';
import { isText, listOf, recordOf } from '../../web/src/shared/guards.ts';
import { textOf } from '../../web/src/shared/errors.ts';
import { Args, must } from '../lib/args.ts';
import { readJson, readList, readShowcase } from './list.ts';
const args = new Args();
const sample = args.number('--sample', 0);
const before = args.value('--before');
const web = path.join(import.meta.dirname, '../../web');
const list = readList();
const showcase = readShowcase();
let bad = 0;
const say = (what: string, all: string[]) => {
  if (all.length) bad++;
  console.log(
    all.length ? 'FAIL' : 'ok  ',
    what + (all.length ? `: ${all.length}, ${all.slice(0, 8).join('; ')}` : ''),
  );
};
const url = (g: Release) => (/^https:/.test(g.file) ? g.file : list.base + g.file);
const games = address(list.games);
const files = games.flatMap((g): [string, Release][] => [
  [g.title, g],
  ...Object.entries(g.in ?? {}).map(([l, e]): [string, Release] => [`${g.title} (${l})`, e]),
]);
const pack = (g: Release) =>
  decodeURIComponent(url(g))
    .replace(/^https:\/\/archive\.org\/(download|cors)\//, '')
    .replace(/^(.+?\.zip)\/.*/, '$1');
const twice = (of: (g: Listed) => string | undefined) => {
  const seen = new Map<string | undefined, Listed>();
  return games.flatMap((g) => {
    const k = of(g);
    const was = seen.get(k);
    seen.set(k, g);
    return k && was ? [`${was.title} / ${g.title}`] : [];
  });
};

say(
  'entries that lack something',
  files
    .filter(
      ([, g]) =>
        !g.file ||
        !((g.size ?? 0) > 0) ||
        !/^[\w-]{22}$/.test(g.sum ?? '') ||
        !/^\d+x\d+$/.test(g.screen ?? '') ||
        typeof g.still !== 'string',
    )
    .map(([n]) => n),
);
say(
  'files from elsewhere than the Internet Archive',
  files.filter(([, g]) => !allowed(url(g))).map(([n]) => n),
);
say(
  'one file under two names',
  twice((g) => g.sum),
);
say(
  'one name by one maker twice',
  twice((g) => g.title.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '') + '|' + (g.maker ?? '').toLowerCase()),
);
say(
  'editions in a language that is no code',
  files.length
    ? games.filter((g) => Object.keys(g.in ?? {}).some((l) => !/^[a-z]{2}$/.test(l) || l === 'en')).map((g) => g.title)
    : [],
);
say(
  'packs whose checksum is missing',
  [...new Set(files.map(([, g]) => pack(g)))].filter((p) => !list.packs[p]?.sha1),
);

// The landing page.
const page = web + '/src/landing/billboard-games.ts';
const was = fs.readFileSync(page, 'utf8');
let now = was;
const lost: string[] = [];
for (const s of showcase) {
  const g = games.find((g) => g.sum === s.sum && g.file === s.file);
  const title = s.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const link = new RegExp(`(title:\\s*(["'])${title}\\2,\\s*href:\\s*["']play/)[^"'/]*`);
  if (!g || !link.test(now)) lost.push(s.title);
  else now = now.replace(link, (_, front: string) => front + g.slug);
}
say('games of the landing page that the list has no more', lost);
if (now !== was) {
  fs.writeFileSync(page, now);
  console.log('     links of the landing page put right');
}

if (before) {
  // Only the names, so that a list of any age will do.
  const isNamed = recordOf<{ title: string }>({ title: isText }, {});
  const old = readJson(before, recordOf<{ games: { title: string }[] }>({ games: listOf(isNamed) }, {})).games;
  const key = (g: { title: string }) => g.title.toLowerCase();
  const a = new Set(old.map(key));
  const b = new Set(games.map(key));
  const fresh = games.filter((g) => !a.has(key(g)));
  const gone = old.filter((g) => !b.has(key(g)));
  console.log(`     ${old.length} games before, ${games.length} now; ${fresh.length} new names, ${gone.length} gone`);
  if (fresh.length)
    console.log(
      '     new:',
      fresh
        .slice(0, 60)
        .map((g) => g.title)
        .join('; '),
    );
  if (gone.length)
    console.log(
      '     gone:',
      gone
        .slice(0, 60)
        .map((g) => g.title)
        .join('; '),
    );
}
if (sample) {
  // One of each pack first, then others by chance.
  const by = Map.groupBy(files, ([, g]) => pack(g));
  const any = <T>(v: T[]) => must(v[Math.floor(Math.random() * v.length)], 'a file to ask for');
  const some = [...by.values()].map(any);
  while (some.length < sample) some.push(any(files));
  const wrong: string[] = [];
  const end = Date.now() + 90000;
  let good = 0;
  let late = 0;
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      for (let x; (x = some.pop());) {
        const [name, g] = x;
        if (Date.now() > end) {
          late++;
          continue;
        }
        let why = '';
        for (let i = 0; i < 3; i++)
          try {
            // the Archive is busy at times, which says nothing about the file
            const r = await fetch(url(g), { signal: AbortSignal.timeout(40000) });
            const d = Buffer.from(await r.arrayBuffer());
            why = !r.ok
              ? 'answers ' + r.status
              : d.length !== g.size ||
                  createHash('sha256').update(d).digest().subarray(0, 16).toString('base64url') !== g.sum
                ? 'another file'
                : r.headers.get('access-control-allow-origin')
                  ? ''
                  : 'not for browsers';
            if (!why || r.ok) break;
          } catch (e) {
            why = textOf(e);
          }
        if (why) wrong.push(`${name} (${why})`);
        else good++;
      }
    }),
  );
  say(`files that do not come as the list says, ${good} came${late ? `, ${late} not asked for in time` : ''}`, wrong);
}
process.exit(bad ? 1 : 0);
