import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isString, mapOf, recordOf } from '../../web/src/shared/guards.ts';
import { Args, must } from '../lib/args.ts';
import { inRoot } from '../lib/paths.ts';
import { readJson } from '../library/list.ts';

const USAGE = `usage: node tools/emulator/build-tools.ts
Fetches what builds the emulator into .tools/, unless it is there: the versions tools/emulator/build-tools.json names,
for a Mac with Apple's processor or Linux on x86-64. Prints the folder of each as a line for the shell.
Other versions of any of them make other bytes than those of the release.`;

interface Archive {
  address: string;
  sum: string;
}
interface Tool {
  version: string;
  archives: Record<string, Archive>;
}

const isArchive = recordOf<Archive>({ address: isString, sum: isString }, {});
const isTools = mapOf(recordOf<Tool>({ version: isString, archives: mapOf(isArchive) }, {}));
const tools = readJson(inRoot('tools/emulator/build-tools.json'), isTools);
const machine = `${process.platform}-${process.arch}`;

async function fetchArchive({ address, sum }: Archive): Promise<Buffer> {
  const answer = await fetch(address);
  if (!answer.ok) throw new Error(`${address} answered ${answer.status}`);
  const bytes = Buffer.from(await answer.arrayBuffer());
  const found = createHash('sha256').update(bytes).digest('hex');
  if (found !== sum) throw new Error(`${address} is not the file we know: its SHA-256 is ${found}`);
  return bytes;
}

async function provide(name: string, { version, archives }: Tool): Promise<string> {
  const folder = inRoot('.tools', `${name}-${version}`);
  if (fs.existsSync(folder)) return folder;
  const archive = must(archives[machine] ?? archives.any, `${name} for ${machine} in tools/emulator/build-tools.json`);
  const bytes = await fetchArchive(archive);
  fs.mkdirSync(inRoot('.tools'), { recursive: true });
  const work = fs.mkdtempSync(inRoot('.tools', 'unpacking-'));
  const file = path.join(work, 'archive.tar.gz');
  const unpacked = path.join(work, 'unpacked');
  fs.writeFileSync(file, bytes);
  fs.mkdirSync(unpacked);
  execFileSync('tar', ['-xzf', file, '-C', unpacked]);
  const [first = '', ...others] = fs.readdirSync(unpacked);
  fs.renameSync(others.length ? unpacked : path.join(unpacked, first), folder);
  fs.rmSync(work, { recursive: true });
  console.error(`${name} ${version}: ${Math.round(bytes.length / 1e6)} MB from ${new URL(archive.address).host}`);
  return folder;
}

new Args(USAGE).expectRest(0);
const lines = await Promise.all(
  Object.entries(tools).map(
    async ([name, tool]) => `${name.toUpperCase().replace('-', '_')}='${await provide(name, tool)}'`,
  ),
);
console.log(lines.join('\n'));
