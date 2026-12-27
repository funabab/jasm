import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { isAllowedUrl } from '../../web/src/emulator/games/allowed-hosts.ts';
import type { GameEdition, PublishedEntry } from '../../web/src/emulator/games/game.ts';
import { assignSlugs } from '../../web/src/emulator/games/game-addresses.ts';
import { errorMessage } from '../../web/src/shared/errors.ts';
import { isString, listOf, recordOf } from '../../web/src/shared/guards.ts';
import { Args, must } from '../lib/args.ts';
import { inRoot } from '../lib/paths.ts';
import { packOf, readJson, readList, readShowcase, urlOf } from './list.ts';

interface ListedFile {
  name: string;
  edition: GameEdition;
}

const USAGE = `usage: node tools/library/check.ts [--sample N] [--before OLD.json]
Checks web/catalog/archive.json without playing anything, and puts the links of the landing page right.
  --sample N          also fetches N files out of all the packs from the Internet Archive, as the site does
  --before OLD.json   tells which games are new and which are gone since that list`;
const LANDING_PAGE_GAMES = inRoot('web/src/landing/ending/billboard-games.ts');
const MOST_NAMES_SHOWN = 60;
const DOWNLOADS_AT_ONCE = 6;
const ATTEMPTS = 3;
const SAMPLE_TIME_MS = 90_000;

const args = new Args(USAGE);
const sampleSize = args.number('--sample', 0);
const oldList = args.value('--before');
args.expectRest(0);

const list = readList();
const games = assignSlugs(list.games);
const files = games.flatMap((game): ListedFile[] => [
  { name: game.title, edition: game },
  ...Object.entries(game.in ?? {}).map(([language, edition]) => ({ name: `${game.title} (${language})`, edition })),
]);
let failed = false;

function report(problem: string, names: string[]): void {
  if (names.length) failed = true;
  const found = names.length ? `: ${names.length}, ${names.slice(0, 8).join('; ')}` : '';
  console.log(names.length ? 'FAIL' : 'ok  ', problem + found);
}

const namesOf = (isWrong: (edition: GameEdition) => boolean): string[] =>
  files.filter(({ edition }) => isWrong(edition)).map(({ name }) => name);

function findTwice(keyOf: (game: PublishedEntry) => string | undefined): string[] {
  const firstByKey = new Map<string, PublishedEntry>();
  const pairs: string[] = [];
  for (const game of games) {
    const key = keyOf(game);
    if (!key) continue;
    const first = firstByKey.get(key);
    if (first) pairs.push(`${first.title} / ${game.title}`);
    firstByKey.set(key, game);
  }
  return pairs;
}

const isIncomplete = (edition: GameEdition): boolean =>
  !edition.file ||
  !((edition.size ?? 0) > 0) ||
  !/^[\w-]{22}$/.test(edition.sum ?? '') ||
  !/^\d+x\d+$/.test(edition.screen ?? '') ||
  typeof edition.still !== 'string';
const isForeignLanguageCode = (code: string): boolean => /^[a-z]{2}$/.test(code) && code !== 'en';
const comparableName = ({ title, maker }: PublishedEntry): string =>
  `${title.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')}|${(maker ?? '').toLowerCase()}`;

function checkEntries(): void {
  report('entries that lack something', namesOf(isIncomplete));
  report(
    'files from elsewhere than the Internet Archive',
    namesOf((edition) => !isAllowedUrl(urlOf(edition, list.base))),
  );
  report(
    'one file under two names',
    findTwice(({ sum }) => sum),
  );
  report('one name by one maker twice', findTwice(comparableName));
  report(
    'editions in a language that is no code',
    games.filter((game) => !Object.keys(game.in ?? {}).every(isForeignLanguageCode)).map(({ title }) => title),
  );
  const packs = new Set(files.map(({ edition }) => packOf(edition, list.base)));
  report(
    'packs whose checksum is missing',
    [...packs].filter((pack) => !list.packs[pack]?.sha1),
  );
}

function updateLandingPage(): void {
  const before = fs.readFileSync(LANDING_PAGE_GAMES, 'utf8');
  let after = before;
  const lost: string[] = [];
  for (const { title, sum, file } of readShowcase()) {
    const game = games.find((candidate) => candidate.sum === sum && candidate.file === file);
    const link = new RegExp(`(title:\\s*(["'])${RegExp.escape(title)}\\2,\\s*href:\\s*["']play/)[^"'/]*`);
    if (game && link.test(after)) after = after.replace(link, (_, front: string) => front + game.slug);
    else lost.push(title);
  }
  report('games of the landing page that the list has no more', lost);
  if (after === before) return;
  fs.writeFileSync(LANDING_PAGE_GAMES, after);
  console.log('     links of the landing page put right');
}

function compareWith(oldListFile: string): void {
  const isNamed = recordOf<{ title: string }>({ title: isString }, {});
  const isOldList = recordOf<{ games: { title: string }[] }>({ games: listOf(isNamed) }, {});
  const oldGames = readJson(oldListFile, isOldList).games;
  const nameOf = ({ title }: { title: string }) => title.toLowerCase();
  const oldNames = new Set(oldGames.map(nameOf));
  const newNames = new Set(games.map(nameOf));
  const added = games.filter((game) => !oldNames.has(nameOf(game)));
  const gone = oldGames.filter((game) => !newNames.has(nameOf(game)));
  console.log(
    `     ${oldGames.length} games before, ${games.length} now; ${added.length} new names, ${gone.length} gone`,
  );
  for (const [heading, named] of [
    ['new', added],
    ['gone', gone],
  ] as const) {
    const titles = named.slice(0, MOST_NAMES_SHOWN).map(({ title }) => title);
    if (titles.length) console.log(`     ${heading}:`, titles.join('; '));
  }
}

function chooseSample(size: number): ListedFile[] {
  const chooseOne = (candidates: ListedFile[]) =>
    must(candidates[Math.floor(Math.random() * candidates.length)], 'a file to ask for');
  const oneOfEachPack = [...Map.groupBy(files, ({ edition }) => packOf(edition, list.base)).values()].map(chooseOne);
  const others = Array.from({ length: Math.max(0, size - oneOfEachPack.length) }, () => chooseOne(files));
  return [...oneOfEachPack, ...others];
}

async function problemWithDownload(edition: GameEdition): Promise<string> {
  let problem = '';
  for (let attempt = 0; attempt < ATTEMPTS; attempt++)
    try {
      const response = await fetch(urlOf(edition, list.base), { signal: AbortSignal.timeout(40_000) });
      const content = Buffer.from(await response.arrayBuffer());
      if (!response.ok) {
        problem = `answers ${response.status}`;
        continue;
      }
      const checksum = createHash('sha256').update(content).digest().subarray(0, 16).toString('base64url');
      if (content.length !== edition.size || checksum !== edition.sum) return 'another file';
      return response.headers.has('access-control-allow-origin') ? '' : 'not for browsers';
    } catch (e) {
      problem = errorMessage(e);
    }
  return problem;
}

async function fetchSample(size: number): Promise<void> {
  const sample = chooseSample(size);
  const wrong: string[] = [];
  const end = Date.now() + SAMPLE_TIME_MS;
  let good = 0;
  let notAsked = 0;
  const fetchAll = async () => {
    for (let file = sample.pop(); file; file = sample.pop()) {
      if (Date.now() > end) {
        notAsked++;
        continue;
      }
      const problem = await problemWithDownload(file.edition);
      if (problem) wrong.push(`${file.name} (${problem})`);
      else good++;
    }
  };
  await Promise.all(Array.from({ length: DOWNLOADS_AT_ONCE }, fetchAll));
  const late = notAsked ? `, ${notAsked} not asked for in time` : '';
  report(`files that do not come as the list says, ${good} came${late}`, wrong);
}

checkEntries();
updateLandingPage();
if (oldList) compareWith(oldList);
if (sampleSize) await fetchSample(sampleSize);
process.exit(failed ? 1 : 0);
