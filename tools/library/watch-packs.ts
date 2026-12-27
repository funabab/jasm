import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import zlib from 'node:zlib';
import type { GameEdition } from '../../web/src/emulator/games/game.ts';
import { errorMessage } from '../../web/src/shared/errors.ts';
import { isRecord, isString, recordOf } from '../../web/src/shared/guards.ts';
import { Args, must } from '../lib/args.ts';
import { catalog, pathInArchive, readList } from './list.ts';
import type { Pack } from './list.ts';
import { fetchPatiently, fetchZipDirectory } from './zip-directory.ts';
import type { ChecksumsByName } from './zip-directory.ts';

interface ArchiveFile {
  name: string;
  sha1?: string;
  size?: string;
  mtime?: string;
}
interface ChangedPack {
  name: string;
  current: ArchiveFile | undefined;
}
type ItemMetadata = Record<string, unknown>;

const USAGE = `usage: node tools/library/watch-packs.ts [--report FILE.md] [--names FOLDER]
       node tools/library/watch-packs.ts --names FOLDER --save
Compares the packs of web/catalog/archive.json with what the Internet Archive has now, and writes
those that changed to web/catalog/hidden.json: the site is built without their games.
  --report FILE.md   writes what changed
  --names FOLDER     compares with the names that --save kept there
  --save             keeps the names in each pack in the folder`;
const ZIPS_AT_ONCE = 6;
const MOST_NAMES_SHOWN = 200;
const WAIT_BEFORE_ASKING_AGAIN_MS = 20_000;

const args = new Args(USAGE);
const reportFile = args.value('--report');
const namesFolder = args.value('--names');
const savesNames = args.has('--save');
args.expectRest(0);

const list = readList();
const packs = Object.entries(list.packs);
const isArchiveFile = recordOf<ArchiveFile>({ name: isString }, { sha1: isString, size: isString, mtime: isString });
const isArray = (value: unknown): value is unknown[] => Array.isArray(value);
const isEmpty = (value: object): boolean => !Object.keys(value).length;
const itemOf = (pack: string): string => pack.split('/')[0] ?? pack;
const urlOfPack = (pack: string): string =>
  `https://archive.org/download/${pack.split('/').map(encodeURIComponent).join('/')}`;
const namesFileOf = (folder: string, pack: string): string =>
  path.join(folder, `${pack.replace(/[^\w.-]+/g, '_')}.tsv.gz`);

async function askForMetadata(item: string): Promise<ItemMetadata | null> {
  const readJson = (response: Response): Promise<unknown> => response.json();
  const metadata = await fetchPatiently(`https://archive.org/metadata/${item}`, readJson).catch(() => null);
  return isRecord(metadata) ? metadata : null;
}

async function fetchMetadata(item: string): Promise<ItemMetadata | null> {
  const metadata = await askForMetadata(item);
  if (!metadata || !isEmpty(metadata)) return metadata;
  await sleep(WAIT_BEFORE_ASKING_AGAIN_MS);
  return askForMetadata(item);
}

const isAnswered = (metadata: ItemMetadata | null | undefined): metadata is ItemMetadata =>
  !!metadata && ('files' in metadata || !!metadata.is_dark || isEmpty(metadata));

async function findChangedPacks(): Promise<{ changed: ChangedPack[]; unanswered: string[] }> {
  const items = [...new Set(packs.map(([name]) => itemOf(name)))];
  const metadataByItem = new Map(
    await Promise.all(items.map(async (item) => [item, await fetchMetadata(item)] as const)),
  );
  const changed: ChangedPack[] = [];
  const unanswered: string[] = [];
  for (const [name, { sha1 }] of packs) {
    const item = itemOf(name);
    const metadata = metadataByItem.get(item);
    if (!isAnswered(metadata)) {
      unanswered.push(name);
      continue;
    }
    const files = metadata.files ?? [];
    if (!isArray(files)) throw new Error(`the Archive describes ${item} in another way than before`);
    const current = files.filter(isArchiveFile).find((file) => `${item}/${file.name}` === name);
    if (current?.sha1 !== sha1) changed.push({ name, current });
  }
  return { changed, unanswered };
}

async function saveNames(folder: string): Promise<void> {
  fs.mkdirSync(folder, { recursive: true });
  const waiting = packs.filter(([name]) => name.endsWith('.zip'));
  const saveAll = async () => {
    for (let pack = waiting.pop(); pack; pack = waiting.pop()) {
      const [name, { size }]: [string, Pack] = pack;
      const checksums = await fetchZipDirectory(urlOfPack(name), size);
      const lines = [...checksums].map((entry) => entry.join('\t')).join('\n');
      fs.writeFileSync(namesFileOf(folder, name), zlib.gzipSync(lines, { level: 9 }));
      console.log(`${name}: ${checksums.size} names`);
    }
  };
  await Promise.all(Array.from({ length: ZIPS_AT_ONCE }, saveAll));
}

function readSavedNames(pack: string): ChecksumsByName | null {
  if (!namesFolder || !fs.existsSync(namesFileOf(namesFolder, pack))) return null;
  const lines = zlib
    .gunzipSync(fs.readFileSync(namesFileOf(namesFolder, pack)))
    .toString()
    .split('\n');
  return new Map(
    lines.map((line): [string, string] => {
      const [name = '', checksum = ''] = line.split('\t');
      return [name, checksum];
    }),
  );
}

function describeNames(heading: string, names: string[]): string[] {
  if (!names.length) return [];
  const shown = names.slice(0, MOST_NAMES_SHOWN).map((name) => `    ${name}`);
  return [`${heading}: ${names.length}\n`, ...shown, names.length > MOST_NAMES_SHOWN ? '    …' : '', ''];
}

function compareNames(before: ChecksumsByName, now: ChecksumsByName): string[] {
  const added = [...now.keys()].filter((name) => !before.has(name));
  const gone = [...before.keys()].filter((name) => !now.has(name));
  const changed = [...now].filter(([name, checksum]) => before.has(name) && before.get(name) !== checksum);
  return [
    ...describeNames('Added', added),
    ...describeNames('Gone', gone),
    ...describeNames(
      'Changed',
      changed.map(([name]) => name),
    ),
  ];
}

async function describeChange({ name, current }: ChangedPack, editions: GameEdition[]): Promise<string[]> {
  const paths = editions.map((edition) => pathInArchive(edition, list.base)).filter((file) => file.startsWith(name));
  const uploadedOn = new Date(Number(current?.mtime) * 1000);
  const lines = [
    `## ${name}\n`,
    current
      ? `Uploaded again on ${uploadedOn.toISOString().slice(0, 10)}: ${list.packs[name]?.size} bytes before, ${current.size} now.`
      : 'It is no longer there.',
    `${paths.length} games of the list are in it and are hidden until somebody has looked.\n`,
  ];
  if (!current || !name.endsWith('.zip')) return lines;
  try {
    const now = await fetchZipDirectory(urlOfPack(name), Number(must(current.size, `the size of ${name}`)));
    const before = readSavedNames(name);
    if (before) return [...lines, ...compareNames(before, now)];
    const gone = paths.map((file) => file.slice(name.length + 1)).filter((file) => !now.has(file));
    return [...lines, ...describeNames('Games of the list that are gone', gone)];
  } catch (e) {
    return [...lines, `The names in it could not be read: ${errorMessage(e)}`];
  }
}

const { changed, unanswered } = await findChangedPacks();
if (savesNames) await saveNames(must(namesFolder, '--names FOLDER'));
const editions = list.games.flatMap((game): GameEdition[] => [game, ...Object.values(game.in ?? {})]);
const report: string[] = [];
for (const pack of changed) report.push(...(await describeChange(pack, editions)));
fs.writeFileSync(path.join(catalog, 'hidden.json'), JSON.stringify(changed.map(({ name }) => name)));
if (reportFile) fs.writeFileSync(reportFile, `${report.join('\n')}\n`);
console.log(
  changed.length ? report.join('\n') : `${packs.length - unanswered.length} files are the ones that were checked.`,
);
if (unanswered.length) console.log(`The Archive did not answer for: ${unanswered.join(', ')}`);
